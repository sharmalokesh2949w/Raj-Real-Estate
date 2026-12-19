const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { DatabaseSync } = require("node:sqlite");
const { scrypt } = require("scrypt-js");
const { test } = require("node:test");

const root = path.resolve(__dirname, "..");
const origin = "https://rajrealestate.test";
const adminEmail = "synthetic-admin@example.invalid";
const adminPassword = "synthetic-test-password-2026";
const quietConsole = { error() {} };

function runtimeContext(globals = {}) {
    return {
        AbortSignal,
        ArrayBuffer,
        Blob,
        FormData,
        Headers,
        Request,
        Response,
        TextDecoder,
        TextEncoder,
        URL,
        URLSearchParams,
        Uint8Array,
        atob,
        btoa,
        console: quietConsole,
        crypto: crypto.webcrypto,
        scrypt,
        ...globals
    };
}

function loadCms(fetchImplementation = async () => {
    throw new Error("Unexpected external request in CMS test.");
}) {
    let source = fs.readFileSync(
        path.join(root, "functions/_shared/cms.js"),
        "utf8"
    );
    source = source.replace(
        /^import\s*\{\s*scrypt\s*\}\s*from\s*["']scrypt-js["'];\s*/m,
        ""
    );
    source = source
        .replace(/^export class /gm, "class ")
        .replace(/^export async function /gm, "async function ")
        .replace(/^export function /gm, "function ")
        .replace(/^export \{[^}]+\};?\s*$/gm, "");
    source += `
        globalThis.testCms = {
            handleCmsRequest,
            checkInquiryRateLimit,
            json,
            readJson,
            text,
            ValidationError
        };
    `;

    const context = runtimeContext({ fetch: fetchImplementation });
    vm.createContext(context);
    vm.runInContext(source, context, {
        filename: "functions/_shared/cms.js"
    });
    return { context, cms: context.testCms };
}

function loadHandler(relativePath, exportName, globals = {}) {
    let source = fs.readFileSync(path.join(root, relativePath), "utf8");
    source = source.replace(
        /^import\s*\{[\s\S]*?\}\s*from\s*["']\.\.\/_shared\/cms\.js["'];\s*/m,
        ""
    );
    source = source.replace(
        new RegExp(`export async function ${exportName}\\b`),
        `async function ${exportName}`
    );
    source = source.replace(
        new RegExp(`export function ${exportName}\\b`),
        `function ${exportName}`
    );
    source += `\nglobalThis.testHandler = ${exportName};`;

    const context = runtimeContext(globals);
    vm.createContext(context);
    vm.runInContext(source, context, { filename: relativePath });
    return context.testHandler;
}

function createD1({ migrate = true } = {}) {
    const database = new DatabaseSync(":memory:");
    if (migrate) {
        database.exec(fs.readFileSync(
            path.join(root, "migrations/0001_cms_schema.sql"),
            "utf8"
        ));
        database.exec(fs.readFileSync(
            path.join(root, "migrations/0002_career_applications.sql"),
            "utf8"
        ));
        database.exec(fs.readFileSync(
            path.join(root, "migrations/0003_dynamic_pages.sql"),
            "utf8"
        ));
    }

    const binding = {
        prepare(sql) {
            const statement = database.prepare(sql);
            let values = [];
            const query = {
                bind(...boundValues) {
                    values = boundValues;
                    return query;
                },
                async all() {
                    return { results: statement.all(...values) };
                },
                async first() {
                    return statement.get(...values) || null;
                },
                async run() {
                    const result = statement.run(...values);
                    return {
                        meta: {
                            changes: Number(result.changes),
                            last_row_id: Number(result.lastInsertRowid)
                        }
                    };
                }
            };
            return query;
        }
    };
    return { database, binding };
}

function loadHealthHandler() {
    return loadHandler("functions/api/health.js", "onRequest");
}

function loadFormHandler(relativePath, cms) {
    return loadHandler(relativePath, "onRequestPost", {
        ...cms,
        URL,
        TextEncoder
    });
}

function jsonRequest(pathname, {
    method = "GET",
    body,
    cookie,
    includeOrigin = true,
    ip = "192.0.2.40"
} = {}) {
    const headers = new Headers({ "cf-connecting-ip": ip });
    if (includeOrigin) headers.set("Origin", origin);
    if (cookie) headers.set("Cookie", cookie);
    if (body !== undefined) headers.set("Content-Type", "application/json");
    return new Request(new URL(pathname, origin), {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
}

function projectPayload(overrides = {}) {
    return {
        slug: "test-project",
        name: "Synthetic Test Project",
        category: "jaipur",
        locationLabel: "Jaipur",
        bannerLabel: "Jaipur",
        location: "Synthetic location",
        summary: "Synthetic summary",
        description: "Synthetic project description",
        pageTitle: "Synthetic project title",
        seoDescription: "Synthetic project description",
        cardImage: "/images/logo.png",
        gallery: [],
        layoutImage: "",
        mapImage: "",
        amenities: [],
        videoUrl: "",
        featured: false,
        sortOrder: 1,
        status: "published",
        ...overrides
    };
}

function blogPayload(overrides = {}) {
    return {
        slug: "test-article",
        title: "Synthetic Test Article",
        excerpt: "Synthetic excerpt",
        content: "Synthetic article content.",
        category: "Testing",
        featuredImage: "/images/logo.png",
        publishedAt: "2026-12-02",
        status: "published",
        ...overrides
    };
}

function addAdmin(database) {
    const salt = "synthetic-test-salt";
    const hash = crypto.scryptSync(adminPassword, salt, 64, {
        N: 16384,
        r: 8,
        p: 1,
        maxmem: 64 * 1024 * 1024
    }).toString("hex");
    database.prepare(`
        INSERT INTO admins (email, password_salt, password_hash, created_at)
        VALUES (?, ?, ?, ?)
    `).run(adminEmail, salt, hash, new Date().toISOString());
}

async function login(cms, env, password = adminPassword) {
    const response = await cms.handleCmsRequest(jsonRequest("/api/cms/auth/login", {
        method: "POST",
        body: { email: adminEmail, password }
    }), env);
    return {
        response,
        cookie: (response.headers.get("set-cookie") || "").split(";")[0]
    };
}

function imageUploadRequest(cookie, {
    filename = "synthetic.png",
    bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]),
    type = "image/png"
} = {}) {
    const form = new FormData();
    form.append("image", new Blob([bytes], { type }), filename);
    return new Request(new URL("/api/cms/admin/uploads", origin), {
        method: "POST",
        headers: { Origin: origin, Cookie: cookie },
        body: form
    });
}

test("health distinguishes missing binding, incomplete schema, ready schema, and unavailable D1", async () => {
    const health = loadHealthHandler();
    const missingBinding = await health({ env: {} });
    assert.equal(missingBinding.status, 503);
    assert.equal((await missingBinding.json()).status, "not_ready");

    const empty = createD1({ migrate: false });
    const incomplete = await health({ env: { DB: empty.binding } });
    assert.equal(incomplete.status, 503);
    assert.match((await incomplete.json()).error, /Apply migrations 0001.*0002/);

    const ready = createD1();
    const available = await health({ env: { DB: ready.binding } });
    assert.equal(available.status, 200);
    assert.deepEqual(await available.json(), { status: "ok" });

    const unavailable = await health({
        env: { DB: { prepare() { throw new Error("private D1 details"); } } }
    });
    assert.equal(unavailable.status, 503);
    assert.deepEqual(await unavailable.json(), {
        status: "not_ready",
        error: "CMS database is unavailable."
    });
});

test("login, session, logout, CSRF, unprovisioned admin, and protected routes behave safely", async () => {
    const { cms } = loadCms();
    const empty = createD1({ migrate: false });
    const missingSchema = await cms.handleCmsRequest(
        jsonRequest("/api/cms/auth/login", {
            method: "POST",
            body: { email: adminEmail, password: adminPassword }
        }),
        { DB: empty.binding }
    );
    assert.equal(missingSchema.status, 503);
    assert.match((await missingSchema.json()).error, /schema is incomplete/);

    const ready = createD1();
    const env = { DB: ready.binding };
    const unprovisioned = await login(cms, env);
    assert.equal(unprovisioned.response.status, 503);
    assert.match((await unprovisioned.response.json()).error, /administrator is not provisioned/);

    addAdmin(ready.database);
    const badOrigin = await cms.handleCmsRequest(
        jsonRequest("/api/cms/auth/login", {
            method: "POST",
            body: { email: adminEmail, password: adminPassword },
            includeOrigin: false
        }),
        env
    );
    assert.equal(badOrigin.status, 403);

    const invalid = await login(cms, env, "wrong-synthetic-password");
    assert.equal(invalid.response.status, 401);
    assert.equal(invalid.response.headers.has("set-cookie"), false);

    const unauthenticated = await cms.handleCmsRequest(
        jsonRequest("/api/cms/admin/projects"),
        env
    );
    assert.equal(unauthenticated.status, 401);

    const signedIn = await login(cms, env);
    assert.equal(signedIn.response.status, 200);
    const payload = await signedIn.response.json();
    assert.deepEqual(payload.admin, { email: adminEmail });
    assert.doesNotMatch(JSON.stringify(payload), /password|salt|hash/i);
    assert.match(signedIn.response.headers.get("set-cookie"), /HttpOnly/i);
    assert.match(signedIn.response.headers.get("set-cookie"), /Secure/i);
    assert.match(signedIn.response.headers.get("set-cookie"), /SameSite=Strict/i);

    const session = await cms.handleCmsRequest(
        jsonRequest("/api/cms/auth/session", { cookie: signedIn.cookie }),
        env
    );
    assert.equal(session.status, 200);
    assert.deepEqual((await session.json()).admin, {
        id: 1,
        email: adminEmail
    });

    const logout = await cms.handleCmsRequest(
        jsonRequest("/api/cms/auth/logout", {
            method: "POST",
            cookie: signedIn.cookie
        }),
        env
    );
    assert.equal(logout.status, 204);
    assert.match(logout.headers.get("set-cookie"), /Max-Age=0/);

    const expiredSession = await cms.handleCmsRequest(
        jsonRequest("/api/cms/auth/session", { cookie: signedIn.cookie }),
        env
    );
    assert.equal(expiredSession.status, 401);
});

test("public project/blog formats and authenticated project/blog CRUD work", async () => {
    const { cms } = loadCms();
    const ready = createD1();
    addAdmin(ready.database);
    const env = { DB: ready.binding };
    const signedIn = await login(cms, env);
    assert.equal(signedIn.response.status, 200);

    const blockedMutation = await cms.handleCmsRequest(
        jsonRequest("/api/cms/admin/projects", {
            method: "POST",
            body: projectPayload(),
            cookie: signedIn.cookie,
            includeOrigin: false
        }),
        env
    );
    assert.equal(blockedMutation.status, 403);

    const projectCreated = await cms.handleCmsRequest(
        jsonRequest("/api/cms/admin/projects", {
            method: "POST",
            body: projectPayload(),
            cookie: signedIn.cookie
        }),
        env
    );
    assert.equal(projectCreated.status, 201);
    assert.equal((await projectCreated.json()).project.slug, "test-project");

    const projectList = await cms.handleCmsRequest(
        jsonRequest("/api/cms/public/projects"),
        env
    );
    assert.equal(projectList.status, 200);
    assert.equal((await projectList.json()).projects[0].name, "Synthetic Test Project");

    const projectUpdate = await cms.handleCmsRequest(
        jsonRequest("/api/cms/admin/projects/test-project", {
            method: "PUT",
            body: projectPayload({ name: "Updated Test Project" }),
            cookie: signedIn.cookie
        }),
        env
    );
    assert.equal(projectUpdate.status, 200);
    const publicProject = await cms.handleCmsRequest(
        jsonRequest("/api/cms/public/projects/test-project"),
        env
    );
    assert.equal((await publicProject.json()).project.name, "Updated Test Project");

    const projectDelete = await cms.handleCmsRequest(
        jsonRequest("/api/cms/admin/projects/test-project", {
            method: "DELETE",
            cookie: signedIn.cookie
        }),
        env
    );
    assert.equal(projectDelete.status, 204);
    assert.equal((await cms.handleCmsRequest(
        jsonRequest("/api/cms/public/projects/test-project"),
        env
    )).status, 404);

    const blogCreated = await cms.handleCmsRequest(
        jsonRequest("/api/cms/admin/blog", {
            method: "POST",
            body: blogPayload(),
            cookie: signedIn.cookie
        }),
        env
    );
    assert.equal(blogCreated.status, 201);
    assert.equal((await blogCreated.json()).post.slug, "test-article");

    const blogList = await cms.handleCmsRequest(
        jsonRequest("/api/cms/public/blog"),
        env
    );
    assert.equal(blogList.status, 200);
    assert.equal((await blogList.json()).posts[0].title, "Synthetic Test Article");

    const blogUpdate = await cms.handleCmsRequest(
        jsonRequest("/api/cms/admin/blog/test-article", {
            method: "PUT",
            body: blogPayload({ title: "Updated Test Article" }),
            cookie: signedIn.cookie
        }),
        env
    );
    assert.equal(blogUpdate.status, 200);
    const publicPost = await cms.handleCmsRequest(
        jsonRequest("/api/cms/public/blog/test-article"),
        env
    );
    assert.equal((await publicPost.json()).post.title, "Updated Test Article");

    const blogDelete = await cms.handleCmsRequest(
        jsonRequest("/api/cms/admin/blog/test-article", {
            method: "DELETE",
            cookie: signedIn.cookie
        }),
        env
    );
    assert.equal(blogDelete.status, 204);
    assert.equal((await cms.handleCmsRequest(
        jsonRequest("/api/cms/public/blog/test-article"),
        env
    )).status, 404);
});

test("inquiry and career submissions validate and persist; unavailable storage returns 503", async () => {
    const { cms } = loadCms();
    const inquiryHandler = loadFormHandler("functions/api/inquiry.js", cms);
    const careerHandler = loadFormHandler("functions/api/career.js", cms);
    const ready = createD1();

    const inquiry = await inquiryHandler({
        request: jsonRequest("/api/inquiry", {
            method: "POST",
            body: {
                name: "Synthetic Inquiry",
                phone: "9876543210",
                email: "visitor@example.invalid",
                message: "Synthetic test only",
                sourceForm: "Test form",
                sourcePage: "/contact"
            }
        }),
        env: { DB: ready.binding }
    });
    assert.equal(inquiry.status, 201);
    assert.equal((await inquiry.json()).success, true);
    assert.equal(ready.database.prepare("SELECT COUNT(*) AS count FROM inquiries").get().count, 1);

    const career = await careerHandler({
        request: jsonRequest("/api/career", {
            method: "POST",
            body: {
                name: "Synthetic Applicant",
                phone: "9876543211",
                email: "applicant@example.invalid",
                address: "Synthetic test address",
                qualification: "Graduate",
                experience: "Fresher",
                appliedPosition: "Sales Executive"
            }
        }),
        env: { DB: ready.binding }
    });
    assert.equal(career.status, 201);
    assert.equal((await career.json()).success, true);
    assert.equal(
        ready.database.prepare("SELECT COUNT(*) AS count FROM career_applications").get().count,
        1
    );

    assert.equal((await inquiryHandler({
        request: jsonRequest("/api/inquiry", { method: "POST", body: {} }),
        env: {}
    })).status, 503);
    assert.equal((await careerHandler({
        request: jsonRequest("/api/career", { method: "POST", body: {} }),
        env: {}
    })).status, 503);

    const broken = {
        prepare() {
            throw new Error("synthetic D1 outage");
        }
    };
    const unavailableInquiry = await inquiryHandler({
        request: jsonRequest("/api/inquiry", {
            method: "POST",
            body: { name: "Synthetic", phone: "9876543210" }
        }),
        env: { DB: broken }
    });
    assert.equal(unavailableInquiry.status, 503);
    const unavailableCareer = await careerHandler({
        request: jsonRequest("/api/career", {
            method: "POST",
            body: {
                name: "Synthetic",
                phone: "9876543210",
                email: "applicant@example.invalid",
                address: "Synthetic",
                qualification: "Graduate",
                experience: "Fresher",
                appliedPosition: "Sales Executive"
            }
        }),
        env: { DB: broken }
    });
    assert.equal(unavailableCareer.status, 503);
});

test("GitHub image uploads keep credentials server-side and use the configured Production branch", async () => {
    const calls = [];
    const githubFetch = async (input, init) => {
        calls.push({ url: new URL(input), init });
        return new Response(JSON.stringify({ content: { path: "uploads/test.png" } }), {
            status: 201,
            headers: { "Content-Type": "application/json" }
        });
    };
    const { cms } = loadCms(githubFetch);
    const ready = createD1();
    addAdmin(ready.database);
    const env = {
        DB: ready.binding,
        GITHUB_TOKEN: "synthetic-server-only-token",
        GITHUB_OWNER: "test-owner",
        GITHUB_REPO: "test-repo",
        GITHUB_ENVIRONMENT: "production",
        GITHUB_BRANCH: "main",
        GITHUB_UPLOAD_DIR: "uploads"
    };
    const signedIn = await login(cms, env);
    const form = new FormData();
    form.append("image", new Blob([
        new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0])
    ], { type: "image/png" }), "synthetic.png");
    const upload = await cms.handleCmsRequest(new Request(
        new URL("/api/cms/admin/uploads", origin),
        {
            method: "POST",
            headers: {
                Origin: origin,
                Cookie: signedIn.cookie
            },
            body: form
        }
    ), env);

    assert.equal(upload.status, 201);
    const result = await upload.json();
    assert.match(result.image.url, /^\/uploads\/[A-Za-z0-9_-]+\.png$/);
    assert.doesNotMatch(JSON.stringify(result), /synthetic-server-only-token/);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].init.method, "PUT");
    assert.equal(
        calls[0].init.headers.Authorization,
        "Bearer synthetic-server-only-token"
    );
    const payload = JSON.parse(calls[0].init.body);
    assert.equal(payload.branch, "main");
    assert.equal(payload.sha, undefined);
});

test("Preview image uploads use the feature branch and return a valid CMS image path", async () => {
    const calls = [];
    const githubFetch = async (input, init) => {
        calls.push({ url: new URL(input), init });
        return new Response(JSON.stringify({ content: { path: "uploads/test.png" } }), {
            status: 201,
            headers: { "Content-Type": "application/json" }
        });
    };
    const { cms } = loadCms(githubFetch);
    const ready = createD1();
    addAdmin(ready.database);
    const env = {
        DB: ready.binding,
        GITHUB_TOKEN: "synthetic-preview-token",
        GITHUB_OWNER: "sharmalokesh2949w",
        GITHUB_REPO: "Raj-Real-Estate",
        GITHUB_BRANCH: "cms-production-fix-2026-12-02",
        GITHUB_ENVIRONMENT: "preview",
        GITHUB_UPLOAD_DIR: "uploads"
    };
    const signedIn = await login(cms, env);
    const upload = await cms.handleCmsRequest(imageUploadRequest(signedIn.cookie), env);

    assert.equal(upload.status, 201);
    const result = await upload.json();
    assert.match(result.image.url, /^\/uploads\/[A-Za-z0-9_-]+\.png$/);
    assert.equal(calls.length, 1);
    assert.equal(
        calls[0].url.pathname.startsWith(
            "/repos/sharmalokesh2949w/Raj-Real-Estate/contents/uploads/"
        ),
        true
    );
    assert.equal(calls[0].init.method, "PUT");
    assert.equal(
        calls[0].init.headers.Authorization,
        "Bearer synthetic-preview-token"
    );
    assert.equal(JSON.parse(calls[0].init.body).branch, "cms-production-fix-2026-12-02");

    const savedPost = await cms.handleCmsRequest(jsonRequest("/api/cms/admin/blog", {
        method: "POST",
        cookie: signedIn.cookie,
        body: blogPayload({
            slug: "uploaded-image-post",
            featuredImage: result.image.url
        })
    }), env);
    assert.equal(savedPost.status, 201);
    assert.equal((await savedPost.json()).post.featured_image, result.image.url);

    const invalidFeaturedImage = await cms.handleCmsRequest(jsonRequest("/api/cms/admin/blog", {
        method: "POST",
        cookie: signedIn.cookie,
        body: blogPayload({
            slug: "invalid-image-path-post",
            featuredImage: "https://example.invalid/image.png"
        })
    }), env);
    assert.equal(invalidFeaturedImage.status, 400);
    assert.equal(
        (await invalidFeaturedImage.json()).error,
        "Featured image must be a site image or CMS upload path."
    );
});

test("GitHub image uploads fail closed when configuration or the Preview branch is invalid", async () => {
    const calls = [];
    const { cms } = loadCms(async (...args) => {
        calls.push(args);
        throw new Error("Unexpected GitHub request.");
    });
    const ready = createD1();
    addAdmin(ready.database);
    const validEnv = {
        DB: ready.binding,
        GITHUB_TOKEN: "synthetic-preview-token",
        GITHUB_OWNER: "sharmalokesh2949w",
        GITHUB_REPO: "Raj-Real-Estate",
        GITHUB_BRANCH: "cms-production-fix-2026-12-02",
        GITHUB_ENVIRONMENT: "preview",
        GITHUB_UPLOAD_DIR: "uploads"
    };
    const signedIn = await login(cms, validEnv);
    const missingConfiguration = { DB: ready.binding };
    const missingToken = { ...validEnv };
    delete missingToken.GITHUB_TOKEN;
    const productionBranchInPreview = { ...validEnv, GITHUB_BRANCH: "main" };

    for (const env of [missingConfiguration, missingToken, productionBranchInPreview]) {
        const response = await cms.handleCmsRequest(
            imageUploadRequest(signedIn.cookie),
            env
        );
        assert.equal(response.status, 503);
        assert.equal(
            (await response.json()).error,
            "GitHub image storage is not configured."
        );
    }
    assert.equal(calls.length, 0);
});

test("GitHub upload rejects unsupported or mismatched extensions and reports API failures", async () => {
    let calls = 0;
    const { cms } = loadCms(async () => {
        calls += 1;
        return new Response(JSON.stringify({ message: "Synthetic permission failure" }), {
            status: 403,
            headers: { "Content-Type": "application/json" }
        });
    });
    const ready = createD1();
    addAdmin(ready.database);
    const env = {
        DB: ready.binding,
        GITHUB_TOKEN: "synthetic-preview-token",
        GITHUB_OWNER: "sharmalokesh2949w",
        GITHUB_REPO: "Raj-Real-Estate",
        GITHUB_BRANCH: "cms-production-fix-2026-12-02",
        GITHUB_ENVIRONMENT: "preview",
        GITHUB_UPLOAD_DIR: "uploads"
    };
    const signedIn = await login(cms, env);

    const unsupportedImage = await cms.handleCmsRequest(imageUploadRequest(signedIn.cookie, {
        filename: "vector.svg",
        bytes: new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>"),
        type: "image/svg+xml"
    }), env);
    assert.equal(unsupportedImage.status, 400);
    assert.match((await unsupportedImage.json()).error, /valid PNG, JPEG, GIF, or WebP/);

    const mismatchedExtension = await cms.handleCmsRequest(imageUploadRequest(signedIn.cookie, {
        filename: "synthetic.svg"
    }), env);
    assert.equal(mismatchedExtension.status, 400);
    assert.match((await mismatchedExtension.json()).error, /extension must match/);
    assert.equal(calls, 0);

    const failedUpload = await cms.handleCmsRequest(
        imageUploadRequest(signedIn.cookie),
        env
    );
    assert.equal(failedUpload.status, 502);
    const failure = await failedUpload.json();
    assert.equal(
        failure.error,
        "GitHub rejected the upload credentials or repository permissions."
    );
    assert.doesNotMatch(JSON.stringify(failure), /synthetic-preview-token/);
    assert.equal(calls, 1);
});

test("dynamic pages support draft persistence, publish, unpublish, duplicate and delete", async () => {
    const { cms } = loadCms();
    const ready = createD1();
    addAdmin(ready.database);
    const env = { DB: ready.binding };
    const signedIn = await login(cms, env);
    assert.equal(signedIn.response.status, 200);

    const create = await cms.handleCmsRequest(jsonRequest("/api/cms/admin/dynamic-pages", {
        method: "POST",
        cookie: signedIn.cookie,
        body: {
            title: "About Us",
            slug: "about-us",
            status: "draft",
            sections: [{
                id: "hero-1",
                type: "hero",
                data: { title: "About Raj Real Estate", text: "Trusted property guidance" },
                appearance: { align: "center" }
            }],
            seoTitle: "About Us | Raj Real Estate",
            metaDescription: "About Raj Real Estate"
        }
    }), env);
    assert.equal(create.status, 201);
    const created = (await create.json()).page;
    assert.equal(created.slug, "about-us");
    assert.equal(created.sections.length, 1);

    const draftPublic = await cms.handleCmsRequest(
        jsonRequest("/api/cms/public/dynamic-pages/about-us"),
        env
    );
    assert.equal(draftPublic.status, 404);

    const edit = await cms.handleCmsRequest(jsonRequest(`/api/cms/admin/dynamic-pages/${created.id}`, {
        method: "PUT",
        cookie: signedIn.cookie,
        body: {
            title: "About Raj Real Estate",
            slug: "about-us",
            status: "draft",
            sections: [{
                id: "hero-1",
                type: "hero",
                data: { title: "About Raj Real Estate", text: "Updated trusted property guidance" },
                appearance: { align: "center" }
            }],
            seoTitle: "About Raj Real Estate",
            metaDescription: "Updated about page"
        }
    }), env);
    assert.equal(edit.status, 200);
    assert.equal((await edit.json()).page.sections[0].data.text, "Updated trusted property guidance");

    const publish = await cms.handleCmsRequest(jsonRequest(
        `/api/cms/admin/dynamic-pages/${created.id}/publish`,
        { method: "POST", cookie: signedIn.cookie, body: {} }
    ), env);
    assert.equal(publish.status, 200);

    const publicPage = await cms.handleCmsRequest(
        jsonRequest("/api/cms/public/dynamic-pages/about-us"),
        env
    );
    assert.equal(publicPage.status, 200);
    assert.equal((await publicPage.json()).page.title, "About Raj Real Estate");

    const unpublish = await cms.handleCmsRequest(jsonRequest(
        `/api/cms/admin/dynamic-pages/${created.id}/unpublish`,
        { method: "POST", cookie: signedIn.cookie, body: {} }
    ), env);
    assert.equal(unpublish.status, 200);

    const unpublishedPublic = await cms.handleCmsRequest(
        jsonRequest("/api/cms/public/dynamic-pages/about-us"),
        env
    );
    assert.equal(unpublishedPublic.status, 404);

    const duplicate = await cms.handleCmsRequest(jsonRequest(
        `/api/cms/admin/dynamic-pages/${created.id}/duplicate`,
        { method: "POST", cookie: signedIn.cookie, body: {} }
    ), env);
    assert.equal(duplicate.status, 201);
    const copied = (await duplicate.json()).page;
    assert.notEqual(copied.slug, created.slug);

    const remove = await cms.handleCmsRequest(jsonRequest(
        `/api/cms/admin/dynamic-pages/${copied.id}`,
        { method: "DELETE", cookie: signedIn.cookie }
    ), env);
    assert.equal(remove.status, 204);
});

test("dynamic pages reject unsafe HTML, URLs and CSS appearance", async () => {
    const { cms } = loadCms();
    const ready = createD1();
    addAdmin(ready.database);
    const env = { DB: ready.binding };
    const signedIn = await login(cms, env);

    const create = await cms.handleCmsRequest(jsonRequest("/api/cms/admin/dynamic-pages", {
        method: "POST",
        cookie: signedIn.cookie,
        body: {
            title: "Sanitized Page",
            slug: "sanitized-page",
            status: "draft",
            sections: [{
                type: "rich-text",
                data: {
                    html: '<img src="/images/logo.png" onerror="alert(1)"><script>alert(1)</script><p onclick="alert(2)">Safe text</p><a href="javascript:alert(3)">bad link</a>'
                },
                appearance: {
                    align: "center",
                    background: "url(javascript:alert(1))",
                    spacing: "calc(999px)"
                }
            }]
        }
    }), env);
    assert.equal(create.status, 201);
    const page = (await create.json()).page;
    assert.doesNotMatch(page.sections[0].data.html, /script|onerror|onclick|javascript\s*:/i);
    assert.equal(page.sections[0].appearance.background, undefined);
    assert.equal(page.sections[0].appearance.spacing, undefined);
    assert.equal(page.sections[0].appearance.align, "center");
});
