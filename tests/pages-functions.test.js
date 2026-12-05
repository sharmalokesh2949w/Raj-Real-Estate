const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const root = path.resolve(__dirname, "..");

function loadHandler(relativePath, exportName, globals = {}) {
    let source = fs.readFileSync(path.join(root, relativePath), "utf8");
    if (relativePath === "functions/api/career.js") {
        source = source.replace(
            /^import\s*\{[\s\S]*?\}\s*from\s*["']\.\.\/_shared\/cms\.js["'];\s*/m,
            ""
        );
    }
    source = source.replace(
        new RegExp(`export async function ${exportName}\\b`),
        `async function ${exportName}`
    );
    source += `\nglobalThis.testHandler = ${exportName};`;

    const context = {
        Request,
        Response,
        Headers,
        URL,
        Error,
        console,
        ...globals
    };
    vm.createContext(context);
    vm.runInContext(source, context, { filename: relativePath });
    return context.testHandler;
}

function loadGithubConfiguration() {
    const source = fs.readFileSync(
        path.join(root, "functions/_shared/cms.js"),
        "utf8"
    );
    const start = source.indexOf("function githubConfiguration(env) {");
    const end = source.indexOf("\nfunction uploadPath(", start);
    assert.ok(start >= 0 && end > start, "GitHub configuration helper is present");

    const context = {};
    vm.createContext(context);
    vm.runInContext(
        `${source.slice(start, end)}\nglobalThis.testGithubConfiguration = githubConfiguration;`,
        context,
        { filename: "functions/_shared/cms.js" }
    );
    return context.testGithubConfiguration;
}

function contextForPath(pathname, status) {
    const queries = [];
    let nextCalls = 0;
    const context = {
        request: new Request(`https://rajrealestate.test${pathname}`),
        env: {
            DB: {
                prepare(sql) {
                    queries.push(sql);
                    return {
                        bind(path) {
                            queries.push(path);
                            return { first: async () => status ? { status } : null };
                        }
                    };
                }
            },
            ASSETS: {
                fetch: async request => {
                    assert.equal(new URL(request.url).pathname, "/404.html");
                    return new Response("<h1>Existing 404</h1>", {
                        headers: { "Content-Type": "text/html" }
                    });
                }
            }
        },
        async next() {
            nextCalls += 1;
            return new Response("<main>Existing static page</main>", {
                headers: { "Content-Type": "text/html" }
            });
        }
    };
    return {
        context,
        queries,
        get nextCalls() {
            return nextCalls;
        }
    };
}

test("draft and deleted CMS pages are blocked across clean, trailing-slash, and encoded paths", async () => {
    const onRequest = loadHandler("functions/_middleware.js", "onRequest");

    for (const status of ["draft", "deleted"]) {
        for (const pathname of ["/about", "/about/", "/%61bout", "/about.html"]) {
            const testContext = contextForPath(pathname, status);
            const response = await onRequest(testContext.context);
            assert.equal(response.status, 404, `${status} ${pathname}`);
            assert.equal(response.headers.get("Cache-Control"), "no-store", pathname);
            assert.equal(await response.text(), "<h1>Existing 404</h1>", pathname);
            assert.equal(testContext.nextCalls, 0, pathname);
            assert.equal(testContext.queries[1], "/about.html", pathname);
        }
    }
});

test("traversal and malformed percent-encoding paths are rejected without D1 lookup", async () => {
    const onRequest = loadHandler("functions/_middleware.js", "onRequest");

    for (const pathname of ["/about%2F..%2Fabout", "/about%ZZ", "/%252e%252e/about"]) {
        const testContext = contextForPath(pathname, null);
        const response = await onRequest(testContext.context);
        assert.equal(response.status, 404, pathname);
        assert.equal(testContext.queries.length, 0, pathname);
        assert.equal(testContext.nextCalls, 0, pathname);
    }
});

test("published CMS pages pass through to their unchanged static asset", async () => {
    const onRequest = loadHandler("functions/_middleware.js", "onRequest");
    const testContext = contextForPath("/about.html", "published");

    const response = await onRequest(testContext.context);

    assert.equal(response.status, 200);
    assert.equal(await response.text(), "<main>Existing static page</main>");
    assert.equal(testContext.nextCalls, 1);
    assert.equal(testContext.queries[1], "/about.html");
});

test("unregistered paths, assets, and API routes pass through without D1 access", async () => {
    const onRequest = loadHandler("functions/_middleware.js", "onRequest");

    for (const pathname of [
        "/not-a-cms-page",
        "/css/style.css",
        "/images/property.webp",
        "/api/cms/public/pages"
    ]) {
        const testContext = contextForPath(pathname, null);
        testContext.context.env.DB.prepare = () => {
            assert.fail(`D1 must not be queried for ${pathname}`);
        };
        const response = await onRequest(testContext.context);
        assert.equal(response.status, 200, pathname);
        assert.equal(testContext.nextCalls, 1, pathname);
    }
});

test("managed pages fail closed when D1 cannot verify publication status", async () => {
    const onRequest = loadHandler("functions/_middleware.js", "onRequest");
    const testContext = contextForPath("/about", null);
    testContext.context.env.DB.prepare = () => {
        throw new Error("database unavailable");
    };

    const response = await onRequest(testContext.context);

    assert.equal(response.status, 503);
    assert.equal(testContext.nextCalls, 0);
});

test("career submissions return 503 and do not insert when rate-limit D1 fails", async () => {
    const logs = [];
    const onRequestPost = loadHandler("functions/api/career.js", "onRequestPost", {
        checkInquiryRateLimit: async (_request, env) => {
            await env.DB.prepare("DELETE FROM api_rate_limits").bind().run();
        },
        json: (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
            status,
            headers: { "Content-Type": "application/json", ...headers }
        }),
        console: { error: (...args) => logs.push(args) }
    });
    const queries = [];
    const env = {
        DB: {
            prepare(sql) {
                queries.push(sql);
                return {
                    bind() {
                        return {
                            run: async () => {
                                throw new Error("simulated D1 failure");
                            }
                        };
                    }
                };
            }
        }
    };
    const request = new Request("https://rajrealestate.test/api/career", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Synthetic" })
    });

    const response = await onRequestPost({ request, env });

    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
        success: false,
        error: "Career applications are temporarily unavailable. Please try again later."
    });
    assert.equal(queries.length, 1);
    assert.match(queries[0], /api_rate_limits/);
    assert.doesNotMatch(queries.join("\n"), /INSERT INTO career_applications/);
    assert.equal(logs.length, 1);
    assert.equal(logs[0][1], "Error");
});

test("image configuration fails closed unless environment and branch match", () => {
    const githubConfiguration = loadGithubConfiguration();
    const baseConfig = {
        GITHUB_TOKEN: "test-token",
        GITHUB_OWNER: "test-owner",
        GITHUB_REPO: "test-repo",
        GITHUB_UPLOAD_DIR: "uploads",
        GITHUB_BRANCH: "main"
    };

    assert.equal(githubConfiguration(baseConfig), null, "local config cannot write to GitHub");
    assert.equal(githubConfiguration({
        ...baseConfig,
        GITHUB_ENVIRONMENT: "preview",
        GITHUB_BRANCH: "main"
    }), null);
    assert.equal(githubConfiguration({
        ...baseConfig,
        GITHUB_ENVIRONMENT: "preview",
        GITHUB_BRANCH: "cms-production-fix-2026-12-02"
    }).branch, "cms-production-fix-2026-12-02");
    assert.equal(githubConfiguration({
        ...baseConfig,
        GITHUB_ENVIRONMENT: "production"
    }).branch, "main");
    assert.equal(githubConfiguration({
        ...baseConfig,
        GITHUB_ENVIRONMENT: "production",
        GITHUB_BRANCH: "cms-production-fix-2026-12-02"
    }), null);
    assert.equal(githubConfiguration({
        ...baseConfig,
        GITHUB_ENVIRONMENT: "unknown"
    }), null);
});
