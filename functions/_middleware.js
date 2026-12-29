import { renderSite } from "./_shared/site.js";

// Previews are public addresses. When PREVIEW_PASSWORD is set, they ask for it (user name: preview).
async function previewGate(request, env, url) {
    if (env.GITHUB_ENVIRONMENT !== "preview" || !env.PREVIEW_PASSWORD || !url.hostname.endsWith(".pages.dev")) return null;
    const sent = request.headers.get("authorization") || "", expected = `Basic ${btoa(`preview:${env.PREVIEW_PASSWORD}`)}`, e = new TextEncoder();
    const [a, b] = await Promise.all([sent, expected].map(x => crypto.subtle.digest("SHA-256", e.encode(x))));
    let difference = 0; const x = new Uint8Array(a), y = new Uint8Array(b);
    for (let i = 0; i < x.length; i += 1) difference |= x[i] ^ y[i];
    return difference === 0 ? null : new Response("This preview is private.", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="Preview", charset="UTF-8"', "Cache-Control": "no-store" } });
}

export async function onRequest(context) {
    const { request, env, next } = context, url = new URL(request.url);
    const gate = await previewGate(request, env, url);
    if (gate) return gate;
    // Encrypted brochures are read by /api/brochure only.
    if (/^\/+vault(\/|$)/i.test(url.pathname)) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
    if (!["GET", "HEAD"].includes(request.method) || /^\/api(?:\/|$)/i.test(url.pathname)) return next();
    if (env.DB) {
        try {
            const response = await renderSite(context);
            if (response) return response;
        } catch (error) {
            // If the database cannot answer, visitors still see how to reach the office.
            console.error("Page could not be rendered:", error?.name, String(error?.message || "").slice(0, 160));
            const page = await env.ASSETS.fetch(new Request(new URL("/busy", url))).catch(() => null);
            return new Response(page?.ok ? page.body : "The website is busy. Please try again in a minute, or call +91 78788 59894.", { status: 503, headers: { "Content-Type": page?.ok ? "text/html; charset=utf-8" : "text/plain; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "60" } });
        }
    }
    return next();
}
