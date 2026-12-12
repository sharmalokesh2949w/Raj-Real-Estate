import { renderBlogListingPage } from "../_shared/blog-public.js";

export async function onRequestGet(context) {
    if (!context.env.DB) return new Response("Blog content is unavailable.", { status: 503 });
    const { results = [] } = await context.env.DB.prepare(`
        SELECT slug, title, excerpt, content, category, featured_image, published_at,
               author, tags_json, seo_title, seo_description, canonical_url,
               social_title, social_description, social_image, content_json, updated_at
        FROM cms_blog_posts
        WHERE status = 'published'
        ORDER BY published_at DESC, title COLLATE NOCASE ASC
    `).all();
    const asset = await context.env.ASSETS.fetch(
        new Request(new URL("/blog.html", context.request.url))
    );
    if (!asset.ok) return new Response("The Blog listing template is unavailable.", { status: 503 });
    const html = renderBlogListingPage(await asset.text(), results);
    return new Response(html, {
        status: 200,
        headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff"
        }
    });
}
