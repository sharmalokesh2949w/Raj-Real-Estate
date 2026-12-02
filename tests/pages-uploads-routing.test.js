const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const root = path.resolve(__dirname, "..");
const backendProxyUrl = pathToFileURL(
    path.join(root, "functions", "_shared", "backend-proxy.mjs")
).href;

async function loadUploadsRoute() {
    const source = fs.readFileSync(
        path.join(root, "functions", "uploads", "[[path]].js"),
        "utf8"
    ).replace("../_shared/backend-proxy.mjs", backendProxyUrl);
    return import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
}

test("Pages-served upload assets bypass the legacy backend", async () => {
    const { onRequest } = await loadUploadsRoute();
    const originalFetch = global.fetch;
    let backendRequests = 0;
    global.fetch = async () => {
        backendRequests += 1;
        throw new Error("unexpected legacy request");
    };

    try {
        const request = new Request("https://preview.example/uploads/550e8400-e29b-41d4-a716-446655440000.png");
        const response = await onRequest({
            request,
            env: {
                ASSETS: {
                    fetch: async assetRequest => {
                        assert.equal(assetRequest.url, request.url);
                        return new Response("Preview image", {
                            headers: { "Content-Type": "image/png" }
                        });
                    }
                }
            }
        });

        assert.equal(response.status, 200);
        assert.equal(await response.text(), "Preview image");
        assert.equal(backendRequests, 0);
    } finally {
        global.fetch = originalFetch;
    }
});

test("missing Pages upload assets retain safe legacy fallback without credentials", async () => {
    const { onRequest } = await loadUploadsRoute();
    const originalFetch = global.fetch;
    let forwardedRequest;
    global.fetch = async request => {
        forwardedRequest = request;
        return new Response("Legacy image", {
            headers: { "Content-Type": "image/jpeg" }
        });
    };

    try {
        const request = new Request(
            "https://preview.example/uploads/550e8400-e29b-41d4-a716-446655440000.jpeg",
            {
                headers: {
                    Authorization: "Bearer user-secret",
                    Cookie: "session=user-secret"
                }
            }
        );
        const response = await onRequest({
            request,
            env: {
                ASSETS: {
                    fetch: async () => new Response(null, { status: 404 })
                }
            }
        });

        assert.equal(response.status, 200);
        assert.equal(await response.text(), "Legacy image");
        assert.equal(new URL(forwardedRequest.url).origin, "https://raj-real-estate.onrender.com");
        assert.equal(new URL(forwardedRequest.url).pathname, "/uploads/550e8400-e29b-41d4-a716-446655440000.jpeg");
        assert.equal(forwardedRequest.headers.has("authorization"), false);
        assert.equal(forwardedRequest.headers.has("cookie"), false);
    } finally {
        global.fetch = originalFetch;
    }
});

test("Pages asset errors are returned without falling through to the legacy backend", async () => {
    const { onRequest } = await loadUploadsRoute();
    const originalFetch = global.fetch;
    let backendRequests = 0;
    global.fetch = async () => {
        backendRequests += 1;
        return new Response("unexpected", { status: 200 });
    };

    try {
        const response = await onRequest({
            request: new Request("https://preview.example/uploads/550e8400-e29b-41d4-a716-446655440000.png"),
            env: {
                ASSETS: {
                    fetch: async () => new Response("asset backend error", { status: 503 })
                }
            }
        });

        assert.equal(response.status, 503);
        assert.equal(await response.text(), "asset backend error");
        assert.equal(backendRequests, 0);
    } finally {
        global.fetch = originalFetch;
    }
});

test("upload route rejects unsafe paths and unsupported methods before asset or backend access", async () => {
    const { onRequest } = await loadUploadsRoute();
    const originalFetch = global.fetch;
    let assetRequests = 0;
    let backendRequests = 0;
    global.fetch = async () => {
        backendRequests += 1;
        return new Response("unexpected", { status: 200 });
    };
    const env = {
        ASSETS: {
            fetch: async () => {
                assetRequests += 1;
                return new Response(null, { status: 404 });
            }
        }
    };

    try {
        for (const pathname of [
            "/uploads/%2e%2e%2fprivate.png",
            "/uploads/%2e%2e/private.png",
            "/uploads/.private.png",
            "/uploads/nested//image.png",
            "/uploads/image.svg"
        ]) {
            const response = await onRequest({
                request: new Request(`https://preview.example${pathname}`),
                env
            });
            assert.equal(response.status, 404, pathname);
        }

        const postResponse = await onRequest({
            request: new Request("https://preview.example/uploads/image.png", { method: "POST" }),
            env
        });
        assert.equal(postResponse.status, 405);
        assert.equal(postResponse.headers.get("allow"), "GET, HEAD");
        assert.equal(assetRequests, 0);
        assert.equal(backendRequests, 0);
    } finally {
        global.fetch = originalFetch;
    }
});
