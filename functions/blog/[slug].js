function notFound(context) {
    return context.env.ASSETS.fetch(new Request(new URL("/404.html", context.request.url)))
        .then(page => new Response(page.body, { status: 404, headers: page.headers }));
}

export async function onRequestGet(context) {
    const slug = String(context.params.slug || "");
    if (!/^[a-z0-9-]+$/i.test(slug)) return notFound(context);
    if (!context.env.DB) return new Response("Blog content is unavailable.", { status: 503 });
    const post = await context.env.DB.prepare(
        "SELECT 1 FROM cms_blog_posts WHERE slug = ? AND status = 'published'"
    ).bind(slug).first();
    if (!post) return notFound(context);
    return context.env.ASSETS.fetch(new Request(new URL("/blog-post.html", context.request.url)));
}
