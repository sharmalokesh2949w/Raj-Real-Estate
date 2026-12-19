const cmsPagePaths = new Map([
    ["/", "/"],
    ["/index.html", "/"],
    ["/about", "/about.html"],
    ["/about.html", "/about.html"],
    ["/career", "/career.html"],
    ["/career.html", "/career.html"],
    ["/contact", "/contact.html"],
    ["/contact.html", "/contact.html"],
    ["/projects", "/projects.html"],
    ["/projects.html", "/projects.html"],
    ["/privacypolicy", "/privacypolicy.html"],
    ["/privacypolicy.html", "/privacypolicy.html"],
    ["/why-us", "/why-us.html"],
    ["/why-us.html", "/why-us.html"]
]);

function cmsPagePath(pathname) {
    let decodedPath;
    try {
        decodedPath = decodeURIComponent(pathname);
    } catch {
        return false;
    }

    if (decodedPath.includes("\\") ||
        decodedPath.includes("\0") ||
        decodedPath.includes("%") ||
        decodedPath.includes("//") ||
        decodedPath.split(/[\\/]/).some(segment => segment === "." || segment === "..")) {
        return false;
    }

    const normalizedPath = decodedPath.replace(/\/+$/, "").toLowerCase() || "/";
    return cmsPagePaths.get(normalizedPath) || null;
}

async function notFound(context) {
    const page = await context.env.ASSETS.fetch(
        new Request(new URL("/404.html", context.request.url))
    );
    const headers = new Headers(page.headers);
    headers.set("Cache-Control", "no-store");
    return new Response(page.body, { status: 404, headers });
}

export async function onRequest(context) {
    const { request, env, next } = context;
    if (!["GET", "HEAD"].includes(request.method)) return next();

    const url = new URL(request.url);
    if (/^\/api(?:\/|$)/i.test(url.pathname)) return next();

    const path = cmsPagePath(url.pathname);
    if (path === false) {
        return new Response(null, {
            status: 404,
            headers: { "Cache-Control": "no-store" }
        });
    }
    if (!path) return next();
    if (!env.DB) {
        return new Response("Page publication status is unavailable.", {
            status: 503,
            headers: { "Cache-Control": "no-store" }
        });
    }

    let page;
    try {
        page = await env.DB.prepare(
            "SELECT status FROM cms_pages WHERE path = ?"
        ).bind(path).first();
    } catch (error) {
        console.error(
            "CMS page publication check failed:",
            error instanceof Error
                ? { name: error.name, message: error.message, stack: error.stack }
                : { name: "UnknownError", message: String(error) }
        );
        return new Response("Page publication status is temporarily unavailable.", {
            status: 503,
            headers: { "Cache-Control": "no-store" }
        });
    }

    if (page && page.status !== "published") {
        try {
            return await notFound(context);
        } catch (error) {
            console.error(
                "CMS not-found page could not be served:",
                error instanceof Error ? error.name : "UnknownError"
            );
            return new Response("Page is unavailable.", {
                status: 503,
                headers: { "Cache-Control": "no-store" }
            });
        }
    }
    return next();
}
