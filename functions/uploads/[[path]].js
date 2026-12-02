import { proxyToBackend } from "../_shared/backend-proxy.mjs";

const uploadPathPattern = /^\/uploads\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}\/)*[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}\.(?:png|jpe?g|gif|webp)$/i;

function validUploadPath(pathname) {
    return pathname.length <= 512 &&
        !pathname.includes("..") &&
        !pathname.includes("%") &&
        !pathname.includes("\\") &&
        uploadPathPattern.test(pathname);
}

export async function onRequest({ request, env }) {
    if (!["GET", "HEAD"].includes(request.method)) {
        return new Response("Method not allowed.", {
            status: 405,
            headers: { Allow: "GET, HEAD" }
        });
    }

    const url = new URL(request.url);
    if (!validUploadPath(url.pathname)) {
        return new Response("Not found.", {
            status: 404,
            headers: { "Cache-Control": "no-store" }
        });
    }

    if (typeof env.ASSETS?.fetch === "function") {
        let asset;
        try {
            asset = await env.ASSETS.fetch(request);
        } catch (error) {
            console.error(
                "Pages upload asset lookup failed:",
                error instanceof Error ? error.name : "UnknownError"
            );
            return Response.json(
                { error: "The image is temporarily unavailable." },
                { status: 502 }
            );
        }
        if (asset.status !== 404) return asset;
    }

    return proxyToBackend(request);
}
