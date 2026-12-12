import {
    renderBlogArticlePage,
    relatedBlogPosts
} from "../_shared/blog-public.js";

function notFound(context) {
    return context.env.ASSETS.fetch(new Request(new URL("/404.html", context.request.url)))
        .then(page => new Response(page.body, { status: 404, headers: page.headers }));
}

export async function onRequestGet(context) {
    const slug = String(context.params.slug || "");
    if (!/^[a-z0-9-]+$/i.test(slug)) return notFound(context);
    if (!context.env.DB) return new Response("Blog content is unavailable.", { status: 503 });
    const post = await context.env.DB.prepare(
        `SELECT slug, title, excerpt, content, category, featured_image, published_at,
                author, tags_json, seo_title, seo_description, canonical_url,
                social_title, social_description, social_image, content_json, updated_at
         FROM cms_blog_posts WHERE slug = ? AND status = 'published'`
    ).bind(slug).first();
    if (!post) return notFound(context);
    const { results = [] } = await context.env.DB.prepare(`
        SELECT slug, title, excerpt, content, category, featured_image, published_at,
               author, tags_json, seo_title, seo_description, canonical_url,
               social_title, social_description, social_image, content_json, updated_at
        FROM cms_blog_posts
        WHERE status = 'published' AND slug <> ?
        ORDER BY published_at DESC, title COLLATE NOCASE ASC
        LIMIT 20
    `).bind(slug).all();
    const related = relatedBlogPosts(results, {
        ...post,
        tags: JSON.parse(post.tags_json || "[]")
    });
    const asset = await context.env.ASSETS.fetch(
        new Request(new URL("/blog-post.html", context.request.url))
    );
    if (!asset.ok) return new Response("The Blog article template is unavailable.", { status: 503 });
    const html = renderBlogArticlePage(await asset.text(), post, related);
    return new Response(html, {
        status: 200,
        headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff"
        }
    });
}
