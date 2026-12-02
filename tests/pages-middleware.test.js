const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");

function loadMiddleware() {
    const source = fs.readFileSync(path.join(root, "functions/_middleware.js"), "utf8")
        .replace("export async function onRequest", "async function onRequest") +
        "\nglobalThis.testMiddleware = onRequest;";
    const context = { Request, Response, Headers, URL, console };
    vm.createContext(context);
    vm.runInContext(source, context);
    return context.testMiddleware;
}

function createContext(pathname, status) {
    const queries = [];
    let nextCalls = 0;
    const context = {
        request: new Request(`https://preview.example${pathname}`),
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
            return new Response("<main>Static page</main>");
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

test("draft and deleted registered pages return the existing 404", async () => {
    const middleware = loadMiddleware();

    for (const status of ["draft", "deleted"]) {
        for (const pathname of ["/about", "/about/", "/%61bout", "/about.html"]) {
            const testContext = createContext(pathname, status);
            const response = await middleware(testContext.context);
            assert.equal(response.status, 404, `${status} ${pathname}`);
            assert.equal(response.headers.get("Cache-Control"), "no-store");
            assert.equal(await response.text(), "<h1>Existing 404</h1>");
            assert.equal(testContext.nextCalls, 0);
            assert.equal(testContext.queries[1], "/about.html");
        }
    }
});

test("published or unregistered pages pass through unchanged", async () => {
    const middleware = loadMiddleware();

    for (const [pathname, status] of [
        ["/about.html", "published"],
        ["/about", null],
        ["/not-a-cms-page", null]
    ]) {
        const testContext = createContext(pathname, status);
        const response = await middleware(testContext.context);
        assert.equal(response.status, 200, pathname);
        assert.equal(await response.text(), "<main>Static page</main>");
        assert.equal(testContext.nextCalls, 1);
    }
});

test("traversal and malformed percent-encoding paths are rejected without D1", async () => {
    const middleware = loadMiddleware();

    for (const pathname of ["/about%2F..%2Fcontact", "/about%ZZ", "/%252e%252e/about"]) {
        const testContext = createContext(pathname, null);
        const response = await middleware(testContext.context);
        assert.equal(response.status, 404, pathname);
        assert.equal(testContext.queries.length, 0);
        assert.equal(testContext.nextCalls, 0);
    }
});

test("API routes, assets, and non-GET methods pass through without D1", async () => {
    const middleware = loadMiddleware();

    for (const pathname of [
        "/api/cms/public/pages",
        "/css/style.css",
        "/images/property.webp",
        "/projects/heritage.html"
    ]) {
        const testContext = createContext(pathname, null);
        testContext.context.env.DB.prepare = () => {
            assert.fail(`D1 must not be queried for ${pathname}`);
        };
        const response = await middleware(testContext.context);
        assert.equal(response.status, 200, pathname);
        assert.equal(testContext.nextCalls, 1);
    }

    const mutation = createContext("/about", null);
    mutation.context.request = new Request("https://preview.example/about", { method: "POST" });
    mutation.context.env.DB.prepare = () => {
        assert.fail("D1 must not be queried for non-GET requests");
    };
    assert.equal((await middleware(mutation.context)).status, 200);
});

test("managed pages fail closed when D1 cannot verify publication status", async () => {
    const middleware = loadMiddleware();
    const testContext = createContext("/about", null);
    testContext.context.env.DB.prepare = () => {
        throw new Error("database unavailable");
    };

    const response = await middleware(testContext.context);
    assert.equal(response.status, 503);
    assert.equal(testContext.nextCalls, 0);
});
