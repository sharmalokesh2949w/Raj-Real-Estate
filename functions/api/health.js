const REQUIRED_TABLES = [
    "admins",
    "cms_sessions",
    "cms_login_attempts",
    "cms_pages",
    "cms_projects",
    "cms_settings",
    "cms_blog_posts",
    "inquiries",
    "api_rate_limits",
    "career_applications",
    "cms_items",
    "cms_media",
    "cms_media_chunks",
    "cms_categories",
    "cms_built_pages",
    "cms_redirects",
    "inquiry_events",
    "brochure_passes",
    "cms_activity"
];

function response(body, status) {
    return Response.json(body, {
        status,
        headers: { "Cache-Control": "no-store" }
    });
}

export async function onRequest({ env }) {
    if (!env?.DB) {
        return response({
            status: "not_ready",
            error: "CMS database binding is missing."
        }, 503);
    }

    try {
        const { results = [] } = await env.DB.prepare(`
            SELECT name FROM sqlite_master
            WHERE type = 'table' AND name IN (${REQUIRED_TABLES.map(() => "?").join(", ")})
        `).bind(...REQUIRED_TABLES).all();
        const found = new Set(results.map(row => row.name));
        const missing = REQUIRED_TABLES.filter(name => !found.has(name));
        if (missing.length) {
            return response({
                status: "not_ready",
                error: "CMS database schema is incomplete. Apply every file in migrations/ in order."
            }, 503);
        }
        return response({ status: "ok" }, 200);
    } catch (error) {
        console.error(
            "CMS health check failed:",
            error instanceof Error ? error.name : "UnknownError"
        );
        return response({
            status: "not_ready",
            error: "CMS database is unavailable."
        }, 503);
    }
}
