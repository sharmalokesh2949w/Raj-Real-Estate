const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");
const { DatabaseSync } = require("node:sqlite");

const root = path.resolve(__dirname, "..");

class LocalD1Statement {
    constructor(statement, values = []) {
        this.statement = statement;
        this.values = values;
    }

    bind(...values) {
        return new LocalD1Statement(this.statement, values);
    }

    async first() {
        return this.statement.get(...this.values) || null;
    }

    async all() {
        return { success: true, results: this.statement.all(...this.values) };
    }

    async run() {
        const result = this.statement.run(...this.values);
        return {
            success: true,
            meta: {
                changes: Number(result.changes),
                last_row_id: Number(result.lastInsertRowid)
            }
        };
    }
}

class LocalD1 {
    constructor(database) {
        this.database = database;
    }

    prepare(sql) {
        return new LocalD1Statement(this.database.prepare(sql));
    }
}

async function loadPagesApi() {
    const d1CmsUrl = pathToFileURL(path.join(root, "functions/_shared/d1-cms.mjs")).href;
    const source = fs.readFileSync(path.join(root, "functions/api/[[path]].js"), "utf8")
        .replaceAll("../_shared/d1-cms.mjs", d1CmsUrl);
    return import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
}

function imageForm(bytes) {
    const form = new FormData();
    form.append("image", new Blob([bytes], { type: "image/png" }), "preview.png");
    return form;
}

test("Preview image writes fail closed and use only the integration branch", async t => {
    const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "raj-preview-upload-"));
    const database = new DatabaseSync(path.join(temporaryDirectory, "test.sqlite"));
    database.exec(fs.readFileSync(path.join(root, "migrations/0001_cms_schema.sql"), "utf8"));
    database.exec(fs.readFileSync(path.join(root, "migrations/0002_google_sheets_outbox.sql"), "utf8"));
    const db = new LocalD1(database);
    const token = "local-test-session-token";
    const adminId = database.prepare(`
        INSERT INTO admins
            (email, password_salt, password_hash, password_algorithm, password_iterations, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
    `).run(
        "preview@example.test",
        "00".repeat(16),
        "00".repeat(32),
        "pbkdf2-sha256",
        600000,
        new Date().toISOString()
    ).lastInsertRowid;
    database.prepare(`
        INSERT INTO cms_sessions (token_hash, admin_id, expires_at, created_at)
        VALUES (?, ?, ?, ?)
    `).run(
        crypto.createHash("sha256").update(token).digest("hex"),
        adminId,
        new Date(Date.now() + 60_000).toISOString(),
        new Date().toISOString()
    );
    t.after(() => {
        database.close();
        fs.rmSync(temporaryDirectory, { recursive: true, force: true });
    });

    const api = await loadPagesApi();
    const png = new Uint8Array([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
        0x00, 0x00, 0x00, 0x00
    ]);
    const request = () => new Request("https://preview.pages.test/api/cms/admin/uploads", {
        method: "POST",
        headers: {
            Cookie: `raj_cms_session=${token}`,
            Origin: "https://preview.pages.test"
        },
        body: imageForm(png)
    });
    const baseConfig = {
        APP_ENV: "preview",
        GITHUB_ENVIRONMENT: "preview",
        GITHUB_BRANCH: "combined-integration",
        GITHUB_OWNER: "sharmalokesh2949w",
        GITHUB_REPO: "Raj-Real-Estate",
        GITHUB_UPLOAD_DIR: "uploads",
        GITHUB_TOKEN: "test-token"
    };
    const originalFetch = global.fetch;
    let fetchCount = 0;
    try {
        global.fetch = async () => {
            fetchCount += 1;
            throw new Error("Unexpected GitHub request");
        };
        for (const config of [
            { ...baseConfig, GITHUB_BRANCH: undefined },
            { ...baseConfig, GITHUB_BRANCH: "main" }
        ]) {
            const response = await api.onRequest({
                request: request(),
                env: { DB: db, ...config }
            });
            assert.equal(response.status, 503);
        }
        assert.equal(fetchCount, 0);

        let capturedUrl;
        let capturedInit;
        global.fetch = async (url, init) => {
            capturedUrl = new URL(url);
            capturedInit = init;
            const filePath = decodeURIComponent(capturedUrl.pathname.split("/contents/")[1]);
            return Response.json({ content: { path: filePath, sha: "test-sha" } });
        };
        const uploaded = await api.onRequest({
            request: request(),
            env: { DB: db, ...baseConfig }
        });
        assert.equal(uploaded.status, 201);
        const body = await uploaded.json();
        assert.match(body.image.url, /^\/uploads\/[a-f0-9-]+\.png$/);
        assert.equal(body.image.format, "png");
        assert.equal(body.image.bytes, png.byteLength);
        assert.equal(capturedUrl.hostname, "api.github.com");
        assert.match(capturedUrl.pathname, /^\/repos\/sharmalokesh2949w\/Raj-Real-Estate\/contents\/uploads\//);
        assert.equal(capturedInit.method, "PUT");
        assert.equal(capturedInit.headers.Authorization, "Bearer test-token");
        assert.equal(JSON.parse(capturedInit.body).branch, "combined-integration");

        global.fetch = async () => new Response("denied", { status: 403 });
        const denied = await api.onRequest({
            request: request(),
            env: { DB: db, ...baseConfig }
        });
        assert.equal(denied.status, 502);
        assert.doesNotMatch(await denied.text(), /test-token/);
    } finally {
        global.fetch = originalFetch;
    }
});
