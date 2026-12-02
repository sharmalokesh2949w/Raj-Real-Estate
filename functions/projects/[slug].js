function notFound(context) {
    return context.env.ASSETS.fetch(new Request(new URL("/404.html", context.request.url)))
        .then(page => new Response(page.body, { status: 404, headers: page.headers }));
}

async function serveAsset(context, pathname) {
    return context.env.ASSETS.fetch(new Request(new URL(pathname, context.request.url)));
}

export async function onRequestGet(context) {
    const slug = String(context.params.slug || "");
    const requestUrl = new URL(context.request.url);
    const legacyHtmlSlug = slug.match(/^([a-z0-9-]+)\.html$/i)?.[1];
    if (legacyHtmlSlug) {
        return Response.redirect(
            new URL(`/projects/${legacyHtmlSlug}${requestUrl.search}`, requestUrl),
            301
        );
    }
    if (!/^[a-z0-9-]+$/i.test(slug)) return notFound(context);
    const legacyRedirects = {
        ajmer: "/projects?city=ajmer",
        mumbai: "/projects/navi-mumbai",
        navimumbai: "/projects/navi-mumbai",
        villasinmumbai: "/projects/navi-mumbai?city=villasinmumbai"
    };
    const legacyDestination = legacyRedirects[slug.toLowerCase()];
    if (legacyDestination) {
        const destination = new URL(legacyDestination, requestUrl);
        for (const [key, value] of requestUrl.searchParams) {
            destination.searchParams.append(key, value);
        }
        return Response.redirect(destination, 301);
    }
    if (["jaipur", "navi-mumbai"].includes(slug.toLowerCase())) {
        return serveAsset(context, "/projects.html");
    }
    if (!context.env.DB) {
        return new Response("Project content is unavailable.", { status: 503 });
    }
    const project = await context.env.DB.prepare(
        "SELECT status, page_path FROM cms_projects WHERE slug = ?"
    ).bind(slug).first();
    if (project && project.status !== "published") return notFound(context);
    if (project) {
        const pagePath = project.page_path || `/projects/${slug}.html`;
        const normalizedPath = pagePath.startsWith("/") ? pagePath : `/${pagePath}`;
        let existingPage = await serveAsset(context, normalizedPath);
        if (!existingPage.ok && !/\.[a-z0-9]+$/i.test(normalizedPath)) {
            existingPage = await serveAsset(context, `${normalizedPath}.html`);
        }
        if (existingPage.ok) return existingPage;
        return serveAsset(context, "/cms/project-template.html");
    }
    const legacyPage = await serveAsset(context, `/projects/${slug}.html`);
    return legacyPage.ok ? legacyPage : notFound(context);
}
