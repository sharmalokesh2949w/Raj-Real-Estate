export async function onRequestGet(context) {
    const origin = new URL(context.request.url).origin;
    const dynamicPages = context.env.DB
        ? (await context.env.DB.prepare(`
            SELECT slug, updated_at FROM cms_dynamic_pages
            WHERE status = 'published' ORDER BY updated_at DESC
        `).all()).results || []
        : [];
    const staticUrls = [
        "", "about", "career", "contact", "projects", "projects/jaipur",
        "projects/navi-mumbai", "privacypolicy", "why-us", "blog"
    ];
    const urls = [...new Set([...staticUrls, ...dynamicPages.map(page => page.slug)])];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(path => `  <url><loc>${origin}/${path}</loc></url>`).join("\n")}
</urlset>`;
    return new Response(xml, {
        headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=300" }
    });
}
