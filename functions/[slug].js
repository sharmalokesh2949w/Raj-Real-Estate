const RESERVED_ROOT_SEGMENTS = new Set([
    "admin", "api", "blog", "projects", "images", "css", "js", "uploads",
    "about", "career", "contact", "privacypolicy", "why-us", "404"
]);

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[character]));
}

function safeUrl(value) {
    const url = String(value || "").trim();
    if (/^(?:javascript|vbscript|data)\s*:/i.test(url)) return "";
    return /^(?:https?:\/\/|\/(?!\/)|#)/i.test(url) ? url : "";
}

function renderBlock(block) {
    const data = block?.data && typeof block.data === "object" ? block.data : {};
    const title = escapeHtml(data.title || data.heading || "");
    const text = escapeHtml(data.text || data.description || "");
    const image = escapeHtml(safeUrl(data.image || data.src || ""));
    const buttonText = escapeHtml(data.buttonText || data.label || "");
    const buttonUrl = escapeHtml(safeUrl(data.buttonUrl || data.url || ""));
    const appearance = block?.appearance && typeof block.appearance === "object" ? block.appearance : {};
    const align = ["left", "center", "right"].includes(appearance.align) ? appearance.align : "left";
    const background = typeof appearance.background === "string" &&
        /^(#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla)\([^)]{0,80}\)|transparent)$/i.test(appearance.background)
        ? appearance.background : "";
    const spacing = typeof appearance.spacing === "string" &&
        /^(?:0|(?:\d+(?:\.\d+)?)(?:px|rem|em|%))$/i.test(appearance.spacing)
        ? appearance.spacing : "";
    const style = `text-align:${align};${background ? `background:${escapeHtml(background)};` : ""}${spacing ? `padding:${escapeHtml(spacing)} 0;` : ""}`;
    switch (block?.type) {
        case "hero":
            return `<section class="dynamic-page-section dynamic-hero" style="${style}">${image ? `<img src="${image}" alt="${escapeHtml(data.alt || title)}">` : ""}<div><h1>${title}</h1>${text ? `<p>${text}</p>` : ""}${buttonText ? `<a class="btn btn-primary" href="${buttonUrl || "#"}">${buttonText}</a>` : ""}</div></section>`;
        case "heading-text":
            return `<section class="dynamic-page-section" style="${style}"><h2>${title}</h2>${text ? `<p>${text}</p>` : ""}</section>`;
        case "rich-text":
            return `<section class="dynamic-page-section" style="${style}">${data.html || ""}</section>`;
        case "image-text":
            return `<section class="dynamic-page-section row g-4 align-items-center" style="${style}">${image ? `<div class="col-md-6"><img class="img-fluid" src="${image}" alt="${escapeHtml(data.alt || title)}"></div>` : ""}<div class="col-md-6"><h2>${title}</h2><p>${text}</p></div></section>`;
        case "full-width-image":
            return `<section class="dynamic-page-section" style="${style}">${image ? `<img class="img-fluid w-100" src="${image}" alt="${escapeHtml(data.alt || title)}">` : ""}</section>`;
        case "gallery":
            return `<section class="dynamic-page-section" style="${style}"><h2>${title}</h2><div class="row g-3">${(Array.isArray(data.images) ? data.images : []).map(src => `<div class="col-md-4"><img class="img-fluid" src="${escapeHtml(safeUrl(src))}" alt=""></div>`).join("")}</div></section>`;
        case "two-column":
        case "three-column":
            return `<section class="dynamic-page-section" style="${style}"><h2>${title}</h2><div class="row g-3">${(Array.isArray(data.columns) ? data.columns : []).map(column => `<div class="${block.type === "two-column" ? "col-md-6" : "col-md-4"}"><h3>${escapeHtml(column.title || "")}</h3><p>${escapeHtml(column.text || "")}</p></div>`).join("")}</div></section>`;
        case "features":
        case "statistics":
            return `<section class="dynamic-page-section" style="${style}"><h2>${title}</h2><div class="row g-3">${(Array.isArray(data.items) ? data.items : []).map(item => `<div class="col-md-4"><strong>${escapeHtml(item.title || item.value || "")}</strong><p>${escapeHtml(item.text || item.label || "")}</p></div>`).join("")}</div></section>`;
        case "cta":
            return `<section class="dynamic-page-section dynamic-cta" style="${style}"><h2>${title}</h2><p>${text}</p>${buttonText ? `<a class="btn btn-primary" href="${buttonUrl || "#"}">${buttonText}</a>` : ""}</section>`;
        case "buttons":
            return `<section class="dynamic-page-section" style="${style}">${(Array.isArray(data.buttons) ? data.buttons : []).map(button => `<a class="btn btn-primary me-2" href="${escapeHtml(safeUrl(button.url)) || "#"}">${escapeHtml(button.label || "Learn more")}</a>`).join("")}</section>`;
        case "project-cards":
            return `<section class="dynamic-page-section" style="${style}"><h2>${title}</h2><div class="row g-3">${(Array.isArray(data.projects) ? data.projects : []).map(project => `<div class="col-md-4"><div class="card h-100">${project.image ? `<img class="card-img-top" src="${escapeHtml(safeUrl(project.image))}" alt="">` : ""}<div class="card-body"><h3 class="h5">${escapeHtml(project.title || "")}</h3><p>${escapeHtml(project.text || "")}</p></div></div></div>`).join("")}</div></section>`;
        case "testimonials":
            return `<section class="dynamic-page-section" style="${style}"><h2>${title}</h2>${(Array.isArray(data.items) ? data.items : []).map(item => `<blockquote class="mb-3"><p>${escapeHtml(item.quote || item.text || "")}</p><footer>${escapeHtml(item.name || "")}</footer></blockquote>`).join("")}</section>`;
        case "faq":
            return `<section class="dynamic-page-section" style="${style}"><h2>${title}</h2>${(Array.isArray(data.items) ? data.items : []).map((item, index) => `<details ${index === 0 ? "open" : ""}><summary>${escapeHtml(item.question || "")}</summary><p>${escapeHtml(item.answer || "")}</p></details>`).join("")}</section>`;
        case "inquiry-form":
            return `<section class="dynamic-page-section" style="${style}"><h2>${title}</h2><form><input class="form-control mb-2" name="name" placeholder="Name"><input class="form-control mb-2" name="phone" placeholder="Phone"><textarea class="form-control mb-2" name="message" placeholder="Message"></textarea><button class="btn btn-primary" type="button">Submit enquiry</button></form></section>`;
        case "location-map":
            return `<section class="dynamic-page-section" style="${style}"><h2>${title}</h2>${text ? `<p>${text}</p>` : ""}${data.embedUrl ? `<div class="ratio ratio-16x9"><iframe src="${escapeHtml(safeUrl(data.embedUrl))}" title="${escapeHtml(title)}" loading="lazy"></iframe></div>` : ""}</section>`;
        case "custom-html":
            return `<section class="dynamic-page-section" style="${style}">${data.html || ""}</section>`;
        default:
            return "";
    }
}

async function assetResponse(context, pathname) {
    try {
        const response = await context.env.ASSETS.fetch(new Request(new URL(pathname, context.request.url)));
        return response.ok ? response : null;
    } catch {
        return null;
    }
}

export async function onRequestGet(context) {
    const url = new URL(context.request.url);
    let pathname;
    try {
        pathname = decodeURIComponent(url.pathname);
    } catch {
        return new Response(null, { status: 404 });
    }
    if (!/^\/[a-zA-Z0-9-]+\/?$/.test(pathname)) return context.next();
    const segments = pathname.split("/").filter(Boolean);
    if (!segments.length || RESERVED_ROOT_SEGMENTS.has(segments[0].toLowerCase()) ||
        /\.[a-z0-9]+$/i.test(segments[0])) {
        return context.next();
    }

    const exactAsset = await assetResponse(context, pathname);
    if (exactAsset) return exactAsset;
    const htmlAsset = await assetResponse(context, `${pathname}.html`);
    if (htmlAsset) return htmlAsset;
    if (!context.env.DB) return new Response("Page content is unavailable.", { status: 503 });

    const slug = segments[0].toLowerCase();
    const page = await context.env.DB.prepare(`
        SELECT title, slug, sections_json, featured_image, seo_title, meta_description,
               canonical_url, social_title, social_description, social_image
        FROM cms_dynamic_pages WHERE slug = ? AND status = 'published'
    `).bind(slug).first();
    if (!page) return context.next();

    let sections = [];
    try { sections = JSON.parse(page.sections_json || "[]"); } catch { sections = []; }
    const projectSlugs = [...new Set(sections.flatMap(section => {
        if (section?.type !== "project-cards" || !Array.isArray(section.data?.projects)) return [];
        return section.data.projects.map(project =>
            typeof project === "string" ? project : project?.slug
        ).filter(Boolean);
    }))];
    let projectRows = [];
    if (projectSlugs.length) {
        try {
            const placeholders = projectSlugs.map(() => "?").join(", ");
            const result = await context.env.DB.prepare(`
                SELECT slug, name, summary, card_image
                FROM cms_projects
                WHERE status = 'published' AND slug IN (${placeholders})
            `).bind(...projectSlugs).all();
            projectRows = result.results || [];
        } catch {
            projectRows = [];
        }
    }
    const projectsBySlug = new Map(projectRows.map(project => [project.slug, project]));
    sections = sections.map(section => {
        if (section?.type !== "project-cards") return section;
        return {
            ...section,
            data: {
                ...(section.data || {}),
                projects: (section.data?.projects || []).map(project => {
                    const slug = typeof project === "string" ? project : project?.slug;
                    const row = projectsBySlug.get(slug);
                    return row ? { title: row.name, text: row.summary, image: row.card_image } : null;
                }).filter(Boolean)
            }
        };
    });
    const index = await assetResponse(context, "/index.html");
    const indexHtml = index ? await index.text() : "";
    const navMatch = indexHtml.match(/<nav\b[^>]*class="[^"]*navbar-custom[^"]*"[\s\S]*?<\/nav>/i);
    const footerMatch = indexHtml.match(/<footer\b[\s\S]*?<\/footer>/i);
    const nav = navMatch?.[0] || "";
    const footer = footerMatch?.[0] || "";
    const title = escapeHtml(page.seo_title || page.title);
    const description = escapeHtml(page.meta_description || "");
    const canonical = escapeHtml(page.canonical_url || url.toString());
    const socialTitle = escapeHtml(page.social_title || page.seo_title || page.title);
    const socialDescription = escapeHtml(page.social_description || page.meta_description || "");
    const socialImage = escapeHtml(page.social_image || page.featured_image || "");
    const body = sections.map(renderBlock).join("");
    const html = `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${description}">
<link rel="canonical" href="${canonical}">
<meta property="og:title" content="${socialTitle}">
<meta property="og:description" content="${socialDescription}">
${socialImage ? `<meta property="og:image" content="${socialImage}">` : ""}
<meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/css/bootstrap.min.css">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap-icons@1.13.1/font/bootstrap-icons.min.css">
<link rel="stylesheet" href="/css/custom.css">
</head><body>${nav}<main class="container dynamic-page-main">${body}</main>${footer}
<script src="/js/site.js"></script></body></html>`;
    return new Response(html, {
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=60" }
    });
}
