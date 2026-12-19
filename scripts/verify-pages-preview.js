const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");

const root = path.resolve(__dirname, "..");
const wrangler = path.join(root, "node_modules", "wrangler", "bin", "wrangler.js");
const databaseName = "raj-real-estate-preview";
const testPassword = "Local-Test-Admin-Password-2026!";
const testEmail = "pages-test@example.invalid";
const testIp = "192.0.2.10";
const testTimestamp = new Date().toISOString();
let assertions = 0;

function check(condition, message) {
    assertions += 1;
    assert.ok(condition, message);
}

function quote(value) {
    return `'${String(value).replace(/'/g, "''")}'`;
}

function runWrangler(args) {
    const result = spawnSync(process.execPath, [wrangler, ...args], {
        cwd: root,
        encoding: "utf8",
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true
    });
    if (result.error || result.status !== 0) {
        throw new Error("Wrangler could not prepare the isolated local Pages test database.");
    }
    return result.stdout;
}

function verifyImporterConflictHandling(persistenceDirectory) {
    const sourcePath = path.join(persistenceDirectory, "conflict-source.sqlite");
    const previousEnvironment = {
        CMS_DATABASE_PATH: process.env.CMS_DATABASE_PATH,
        CMS_DATA_DIR: process.env.CMS_DATA_DIR,
        CMS_UPLOAD_DIR: process.env.CMS_UPLOAD_DIR
    };
    process.env.CMS_DATABASE_PATH = sourcePath;
    process.env.CMS_DATA_DIR = path.dirname(sourcePath);
    process.env.CMS_UPLOAD_DIR = path.join(path.dirname(sourcePath), "uploads");
    const { db: source, seedInitialContent } = require("../cms/database");
    seedInitialContent(root);
    source.close();
    delete require.cache[require.resolve("../cms/database")];
    for (const [key, value] of Object.entries(previousEnvironment)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }

    const writeSource = phoneValue => {
        const source = new DatabaseSync(sourcePath);
        const settings = {
            officeAddress: "Test public office",
            phone: phoneValue,
            whatsapp: "1222222222",
            email: "test@example.invalid",
            businessHours: "Weekdays"
        };
        const updateSetting = source.prepare(`
            UPDATE cms_settings SET value = ?, updated_at = ? WHERE key = ?
        `);
        for (const [key, value] of Object.entries(settings)) {
            updateSetting.run(value, testTimestamp, key);
        }
        source.close();
    };
    const runImporter = () => spawnSync(process.execPath, [
        path.join(root, "scripts", "migrate-sqlite-to-d1.js"),
        "--local"
    ], {
        cwd: root,
        encoding: "utf8",
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
        env: {
            ...process.env,
            CMS_DATABASE_PATH: sourcePath,
            CMS_D1_LOCAL_PERSIST_TO: persistenceDirectory
        }
    });

    writeSource("1111111111");
    const first = runImporter();
    const firstOutput = [first.stderr, first.stdout].filter(Boolean).join("\n").slice(-1000);
    check(first.status === 0,
        `the importer inserts safe local rows (exit ${first.status}): ${firstOutput}`);
    check(/Totals: inserted=0, skipped=25, conflicts=0, failed=0, pending=0, deferred=0, reconciled=20/.test(first.stdout || ""),
        "the importer reconciles local INSERT outcomes and preserves the exact row set");
    const second = runImporter();
    check(second.status === 0, "the importer can be rerun safely");
    check(/Totals: inserted=0, skipped=25, conflicts=0, failed=0/.test(second.stdout || ""),
        "the importer reports idempotent reruns as skipped");

    writeSource("synthetic-conflict");
    const conflict = runImporter();
    check(conflict.status === 1, "conflicting local D1 rows stop the importer");
    check(/Totals: inserted=0, skipped=24, conflicts=1, failed=0/.test(conflict.stdout || ""),
        "the importer reports conflicts and does not continue writing");
    const result = JSON.parse(runWrangler([
        "d1", "execute", databaseName,
        "--local", "--persist-to", persistenceDirectory,
        "--env", "preview",
        "--command",
        "SELECT COUNT(*) AS preserved FROM cms_settings WHERE key = 'phone' AND value = '1111111111'; SELECT COUNT(*) AS projects FROM cms_projects; SELECT COUNT(*) AS pages FROM cms_pages; SELECT COUNT(*) AS blog_posts FROM cms_blog_posts;",
        "--json"
    ]));
    check(result[0].results[0].preserved === 1 &&
        result[1].results[0].projects === 11 &&
        result[2].results[0].pages === 7 &&
        result[3].results[0].blog_posts === 2,
        "existing target data remains unchanged after a conflict");
}

async function unusedPort() {
    const server = net.createServer();
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    const port = server.address().port;
    await new Promise(resolve => server.close(resolve));
    return port;
}

function seedSql() {
    const salt = crypto.randomBytes(16).toString("hex");
    const hash = crypto.scryptSync(testPassword, salt, 64, {
        N: 16384,
        r: 8,
        p: 1,
        maxmem: 64 * 1024 * 1024
    }).toString("hex");
    const now = testTimestamp;
    const settings = [
        ["officeAddress", "Test public office"],
        ["phone", "1111111111"],
        ["whatsapp", "1222222222"],
        ["email", "test@example.invalid"],
        ["businessHours", "Weekdays"],
        ["GITHUB_TOKEN", "test-only-private-marker"],
        ["password_hash", "test-only-private-marker"],
        ["internal_config", "test-only-private-marker"]
    ];
    const settingSql = settings.map(([key, value]) =>
        `INSERT INTO cms_settings (key, value, updated_at) VALUES (${quote(key)}, ${quote(value)}, ${quote(now)});`
    ).join("\n");
    return `
        INSERT INTO admins (email, password_salt, password_hash, created_at)
        VALUES (${quote(testEmail)}, ${quote(salt)}, ${quote(hash)}, ${quote(now)});
        INSERT INTO inquiries
            (name, phone, email, message, budget, project_name, source_form, source_page, status, submitted_at)
        VALUES ('Local Preview Enquiry', '0000000000', 'test@example.invalid',
            'Synthetic local test record.', '', 'Local test', 'Preview test', '/',
            'new', ${quote(now)});
        ${settingSql}
    `;
}

async function waitForServer(origin, processHandle, getLogs) {
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
        if (processHandle.exitCode !== null) {
            throw new Error(`Local Pages preview exited before starting.\n${getLogs()}`);
        }
        try {
            const response = await fetch(`${origin}/api/health`);
            if (response.status === 200) return;
        } catch {
            await new Promise(resolve => setTimeout(resolve, 250));
        }
    }
    throw new Error(`Local Pages preview did not become ready.\n${getLogs()}`);
}

async function request(origin, pathname, {
    method = "GET",
    body,
    cookie,
    originHeader = true,
    ip = testIp
} = {}) {
    const headers = { "cf-connecting-ip": ip };
    if (originHeader) headers.Origin = origin;
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    return fetch(`${origin}${pathname}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: "manual"
    });
}

async function verifyPublicRoutes(origin) {
    const routes = [
        "/",
        "/about",
        "/why-us",
        "/projects",
        "/career",
        "/contact",
        "/blog",
        "/privacypolicy",
        "/projects/heritage"
    ];
    for (const route of routes) {
        const response = await request(origin, route);
        check(response.status === 200, `${route} is served by Pages (HTTP ${response.status})`);
    }

    const rootHtml = await request(origin, "/about.html?campaign=test");
    check([301, 302, 307, 308].includes(rootHtml.status),
        "the legacy root HTML URL redirects to its clean route");
    const rootHtmlTarget = new URL(rootHtml.headers.get("location"), origin);
    check(
        rootHtmlTarget.pathname === "/about" && rootHtmlTarget.search === "?campaign=test",
        "the root HTML redirect preserves its query string"
    );
    const alias = await request(origin, "/projects/navimumbai?campaign=test");
    check(alias.status === 301, "the legacy Navi Mumbai path redirects");
    const aliasTarget = new URL(alias.headers.get("location"), origin);
    check(aliasTarget.pathname === "/projects/navi-mumbai" &&
        aliasTarget.search === "?campaign=test",
    "the Navi Mumbai redirect preserves its query string");
    const legacyHtml = await request(origin, "/projects/heritage.html?campaign=test");
    check(legacyHtml.status === 301, "the legacy project HTML URL redirects");
    const legacyHtmlTarget = new URL(legacyHtml.headers.get("location"), origin);
    check(legacyHtmlTarget.pathname === "/projects/heritage" &&
        legacyHtmlTarget.search === "?campaign=test",
    "the project HTML redirect preserves its query string");
    const canonicalProject = await request(origin, "/projects/navi-mumbai");
    check(canonicalProject.status === 200, "the canonical Navi Mumbai route is served");
}

async function verifyCmsAndSecurity(origin) {
    const publicSettingsResponse = await request(origin, "/api/cms/public/settings");
    check(publicSettingsResponse.status === 200, "public settings API is available");
    const { settings } = await publicSettingsResponse.json();
    check(
        Object.keys(settings).sort().join(",") ===
            ["businessHours", "email", "officeAddress", "phone", "whatsapp"].sort().join(","),
        "public settings returns only the explicit allowlist"
    );
    check(!JSON.stringify(settings).includes("test-only-private-marker"),
        "private setting markers are absent from the public response");

    const unauthorized = await request(origin, "/api/cms/admin/projects");
    check(unauthorized.status === 401, "unauthenticated CMS access is rejected");
    const unauthorizedCareers = await request(origin, "/api/cms/admin/careers");
    check(unauthorizedCareers.status === 401, "unauthenticated career application access is rejected");
    const unauthorizedUpload = await request(origin, "/api/cms/admin/uploads");
    check(unauthorizedUpload.status === 401, "unauthenticated image upload controls are rejected");
    const missingOrigin = await request(origin, "/api/cms/auth/login", {
        method: "POST",
        body: { email: testEmail, password: testPassword },
        originHeader: false
    });
    check(missingOrigin.status === 403, "login requires a same-origin request");

    const invalid = await request(origin, "/api/cms/auth/login", {
        method: "POST",
        body: { email: testEmail, password: "incorrect-password" },
        ip: "192.0.2.11"
    });
    check(invalid.status === 401, "invalid CMS credentials are rejected");

    for (let attempt = 0; attempt < 5; attempt += 1) {
        const response = await request(origin, "/api/cms/auth/login", {
            method: "POST",
            body: { email: testEmail, password: "incorrect-password" },
            ip: "192.0.2.12"
        });
        check(response.status === 401, "invalid login attempt is rejected");
    }
    const lockedOut = await request(origin, "/api/cms/auth/login", {
        method: "POST",
        body: { email: testEmail, password: testPassword },
        ip: "192.0.2.12"
    });
    check(lockedOut.status === 429, "login rate limiting blocks repeated attempts");

    const login = await request(origin, "/api/cms/auth/login", {
        method: "POST",
        body: { email: testEmail, password: testPassword },
        ip: "192.0.2.13"
    });
    check(login.status === 200, "CMS login verifies a migrated-format password hash");
    check(!JSON.stringify(await login.clone().json()).includes("password_hash"),
        "CMS login response does not return a password hash");
    const setCookie = login.headers.get("set-cookie") || "";
    check(/HttpOnly/i.test(setCookie), "CMS session cookie is HttpOnly");
    check(/Secure/i.test(setCookie), "CMS session cookie is Secure");
    check(/SameSite=Strict/i.test(setCookie), "CMS session cookie uses SameSite=Strict");
    const cookie = setCookie.split(";")[0];

    const session = await request(origin, "/api/cms/auth/session", { cookie });
    check(session.status === 200, "CMS session persists across requests");
    const adminProjects = await request(origin, "/api/cms/admin/projects", { cookie });
    check(adminProjects.status === 200, "authenticated CMS access is allowed");
    const adminHtml = await request(origin, "/admin/");
    check((await adminHtml.text()).includes('data-view="careers"'),
        "the CMS dashboard includes career application management");

    const inquirySubmission = await request(origin, "/api/inquiry", {
        method: "POST",
        body: {
            name: "Pages Preview Contact",
            phone: "1555555555",
            email: "contact@example.invalid",
            message: "Synthetic local contact form submission.",
            sourceForm: "Contact page",
            sourcePage: "/contact"
        }
    });
    check(inquirySubmission.status === 201, "contact submissions persist in the local D1 database");
    check((await inquirySubmission.json()).success === true,
        "contact submission reports success only after persistence");

    const projectPayload = {
        slug: "pages-preview-test",
        name: "Pages Preview Test",
        category: "jaipur",
        locationLabel: "Jaipur",
        bannerLabel: "Jaipur",
        location: "Local test",
        summary: "Local-only integration test",
        description: "A local-only test project.",
        pageTitle: "Pages Preview Test",
        seoDescription: "Local test",
        cardImage: "",
        gallery: [],
        layoutImage: "",
        mapImage: "",
        amenities: [],
        videoUrl: "",
        featured: false,
        sortOrder: 500,
        status: "published"
    };
    const createdProject = await request(origin, "/api/cms/admin/projects", {
        method: "POST",
        body: projectPayload,
        cookie
    });
    check(createdProject.status === 201, "authenticated project creation works");
    const publicProject = await request(origin, "/api/cms/public/projects/pages-preview-test");
    check(publicProject.status === 200, "published CMS project is publicly readable");
    const deletedProject = await request(origin, "/api/cms/admin/projects/pages-preview-test", {
        method: "DELETE",
        cookie
    });
    check(deletedProject.status === 204, "project deletion is a CMS soft-delete operation");

    const today = new Date().toISOString().slice(0, 10);
    const blogPayload = {
        slug: "pages-preview-article",
        title: "Pages Preview Article",
        excerpt: "Synthetic local test article.",
        content: "Local-only article content.",
        category: "Testing",
        featuredImage: "/images/heritage/1.png",
        publishedAt: today,
        status: "published"
    };
    const createdPost = await request(origin, "/api/cms/admin/blog", {
        method: "POST",
        body: blogPayload,
        cookie
    });
    check(createdPost.status === 201, "authenticated blog creation works");
    const publicPost = await request(origin, "/api/cms/public/blog/pages-preview-article");
    check(publicPost.status === 200, "published CMS blog post is publicly readable");
    const updatedPost = await request(origin, "/api/cms/admin/blog/pages-preview-article", {
        method: "PUT",
        body: { ...blogPayload, title: "Updated Preview Article" },
        cookie
    });
    check(updatedPost.status === 200, "authenticated blog updates work");
    const deletedPost = await request(origin, "/api/cms/admin/blog/pages-preview-article", {
        method: "DELETE",
        cookie
    });
    check(deletedPost.status === 204, "authenticated blog deletion works");

    const publicPages = await request(origin, "/api/cms/public/pages");
    check(publicPages.status === 200, "public CMS pages API is available");
    const publicPageData = await publicPages.json();
    check(publicPageData.pages.some(page => page.slug === "index"),
        "published managed pages are publicly readable");

    const pageUpdate = await request(origin, "/api/cms/admin/pages/index", {
        method: "PUT",
        body: {
            seoTitle: "Local Preview Home",
            seoDescription: "Synthetic local SEO test.",
            status: "published"
        },
        cookie
    });
    check(pageUpdate.status === 200, "authenticated page SEO updates work");
    const settingsUpdate = await request(origin, "/api/cms/admin/settings", {
        method: "PUT",
        body: {
            officeAddress: "Updated local office",
            phone: "1333333333",
            whatsapp: "1444444444",
            email: "updated@example.invalid",
            businessHours: "Local hours"
        },
        cookie
    });
    check(settingsUpdate.status === 200, "authenticated public website settings update works");

    const inbox = await request(origin, "/api/cms/admin/inquiries", { cookie });
    check(inbox.status === 200, "authenticated enquiry management is available");
    const { inquiries } = await inbox.json();
    check(inquiries.length === 2 &&
        inquiries.some(inquiry => inquiry.name === "Local Preview Enquiry") &&
        inquiries.some(inquiry => inquiry.name === "Pages Preview Contact"),
    "seeded and submitted enquiries are visible to an authenticated admin");
    const statusUpdate = await request(
        origin,
        `/api/cms/admin/inquiries/${inquiries.find(inquiry => inquiry.name === "Pages Preview Contact").id}/status`,
        { method: "PATCH", body: { status: "contacted" }, cookie }
    );
    check(statusUpdate.status === 200, "authenticated enquiry status updates work");

    const careerSubmission = await request(origin, "/api/career", {
        method: "POST",
        body: {
            name: "Pages Preview Applicant",
            phone: "1666666666",
            email: "applicant@example.invalid",
            address: "Synthetic test address",
            qualification: "Graduate",
            experience: "Fresher",
            appliedPosition: "Sales Executive",
            resumeUrl: "https://example.invalid/resume.pdf",
            coverLetter: "Synthetic local application."
        }
    });
    check(careerSubmission.status === 201, "career applications persist in the local D1 database");
    check((await careerSubmission.json()).success === true,
        "career submission reports success only after persistence");
    const careerInbox = await request(origin, "/api/cms/admin/careers?search=Pages+Preview+Applicant", { cookie });
    check(careerInbox.status === 200, "authenticated career application management is available");
    const careerResults = await careerInbox.json();
    check(careerResults.total === 1 &&
        careerResults.applications[0].applied_position === "Sales Executive" &&
        careerResults.applications[0].resume_url === "https://example.invalid/resume.pdf" &&
        careerResults.applications[0].cover_letter === "Synthetic local application.",
    "the CMS exposes all supported career application fields");
    const careerStatus = await request(
        origin,
        `/api/cms/admin/careers/${careerResults.applications[0].id}/status`,
        { method: "PATCH", body: { status: "contacted" }, cookie }
    );
    check(careerStatus.status === 200, "authenticated career application status updates work");
    const summary = await request(origin, "/api/cms/admin/summary", { cookie });
    check((await summary.json()).careers.contacted === 1,
        "career application status is reflected in the CMS summary");

    const logout = await request(origin, "/api/cms/auth/logout", {
        method: "POST",
        cookie
    });
    check(logout.status === 204, "CMS logout succeeds");
    const expiredSession = await request(origin, "/api/cms/auth/session", { cookie });
    check(expiredSession.status === 401, "logout invalidates the session");
}

async function verifyCareerRateLimit(origin) {
    for (let attempt = 0; attempt < 15; attempt += 1) {
        const response = await request(origin, "/api/career", {
            method: "POST",
            body: {},
            ip: "192.0.2.20"
        });
        check(response.status === 400, "invalid career form is rejected before persistence");
    }
    const limited = await request(origin, "/api/career", {
        method: "POST",
        body: {},
        ip: "192.0.2.20"
    });
    check(limited.status === 429, "career submissions are rate limited");
}

async function verifyInquiryRateLimit(origin) {
    for (let attempt = 0; attempt < 15; attempt += 1) {
        const response = await request(origin, "/api/inquiry", {
            method: "POST",
            body: {},
            ip: "192.0.2.30"
        });
        check(response.status === 400, "invalid enquiry form is rejected before persistence");
    }
    const popupLimited = await request(origin, "/api/popupinquiry", {
        method: "POST",
        body: {},
        ip: "192.0.2.30"
    });
    check(popupLimited.status === 429,
        "popup inquiries share the public inquiry rate limit");
}

function stopPreviewProcessTree(processId) {
    if (process.platform !== "win32") return;
    const script = [
        `$rootId = ${Number(processId)};`,
        "$processes = @(Get-CimInstance Win32_Process);",
        "$ids = @($rootId);",
        "do {",
        "  $children = @($processes | Where-Object { $ids -contains $_.ParentProcessId } | Select-Object -ExpandProperty ProcessId);",
        "  $newIds = @($children | Where-Object { $ids -notcontains $_ });",
        "  $ids += $newIds;",
        "} while ($newIds.Count -gt 0);",
        "foreach ($id in $ids) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue; };",
        "Start-Sleep -Milliseconds 250;",
        "$remaining = @(Get-CimInstance Win32_Process | Where-Object { $ids -contains $_.ProcessId });",
        "if ($remaining.Count -gt 0) { exit 1; } else { exit 0; }"
    ].join(" ");
    const result = spawnSync("powershell.exe", [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        script
    ], {
        encoding: "utf8",
        windowsHide: true,
        maxBuffer: 1024 * 1024,
        timeout: 10000
    });
    if (result.error || result.status !== 0) {
        const remaining = spawnSync("powershell.exe", [
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -eq ${Number(processId)} } | Select-Object -ExpandProperty ProcessId`
        ], { encoding: "utf8", windowsHide: true, timeout: 5000 });
        if (remaining.stdout?.trim()) {
            console.error("The local Pages preview process is still running.");
        }
    }
}

async function main() {
    if (!fs.existsSync(path.join(root, "dist"))) {
        throw new Error("Pages output is missing; run npm run build:pages first.");
    }
    const persistenceDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "raj-pages-test-"));
    const seedFile = path.join(persistenceDirectory, "seed.sql");
    let serverProcess;
    let logs = "";
    let runError;
    try {
        runWrangler([
            "d1", "migrations", "apply", databaseName,
            "--local", "--force", "--persist-to", persistenceDirectory,
            "--env", "preview"
        ]);
        fs.writeFileSync(seedFile, seedSql(), { encoding: "utf8", flag: "wx" });
        runWrangler([
            "d1", "execute", databaseName,
            "--local", "--persist-to", persistenceDirectory,
            "--env", "preview",
            "--file", seedFile
        ]);
        fs.unlinkSync(seedFile);
        verifyImporterConflictHandling(persistenceDirectory);

        const port = await unusedPort();
        const origin = `http://127.0.0.1:${port}`;
        serverProcess = spawn(process.execPath, [
            wrangler,
            "pages",
            "dev",
            path.join(root, "dist"),
            "--ip",
            "127.0.0.1",
            "--port",
            String(port),
            "--persist-to",
            persistenceDirectory,
            "--show-interactive-dev-session",
            "false"
        ], {
            cwd: root,
            windowsHide: true,
            stdio: ["ignore", "pipe", "pipe"]
        });
        serverProcess.stdout.on("data", chunk => { logs += chunk.toString(); });
        serverProcess.stderr.on("data", chunk => { logs += chunk.toString(); });

        await waitForServer(origin, serverProcess, () => logs);
        await verifyPublicRoutes(origin);
        await verifyCmsAndSecurity(origin);
        await verifyInquiryRateLimit(origin);
        await verifyCareerRateLimit(origin);
        console.log(`Local Pages integration checks passed (${assertions} assertions).`);
    } catch (error) {
        runError = error;
        console.error(error.message);
        if (logs) console.error(logs.trim());
    } finally {
        if (serverProcess) {
            if (serverProcess.exitCode === null && process.platform === "win32") {
                stopPreviewProcessTree(serverProcess.pid);
            } else if (serverProcess.exitCode === null) {
                serverProcess.kill("SIGTERM");
            }
            await Promise.race([
                new Promise(resolve => serverProcess.once("exit", resolve)),
                new Promise(resolve => setTimeout(resolve, 5000))
            ]);
        }
        if (fs.existsSync(seedFile)) fs.unlinkSync(seedFile);
        try {
            fs.rmSync(persistenceDirectory, {
                recursive: true,
                force: true,
                maxRetries: 10,
                retryDelay: 250
            });
        } catch {
            console.error("The isolated local D1 test directory could not be removed.");
        }
    }
    if (runError) throw runError;
}

main().then(() => process.exit(0)).catch(error => {
    console.error(error.message);
    process.exit(1);
});
