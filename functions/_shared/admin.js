// Signed-in CMS and CRM API. Every route states which roles may use it.
import { scrypt } from "scrypt-js";
import {
    IMAGE_TYPES, authenticate, base64Url, bytesToHex, cookieValue, hashToken, json, readJson, sameOrigin,
    schemaNotReady, SESSION_COOKIE, text, ValidationError, verifyPassword
} from "./cms.js";
import { STAGES, statusForStage } from "./leads.js";
import { checkCss, checkMarkup, checkScript, cleanCode, cleanHtml, contentHtml } from "./html.js";

const now = () => new Date().toISOString();
const day = () => now().slice(0, 10);
const parse = (value, fallback) => { try { return JSON.parse(value) ?? fallback; } catch { return fallback; } };
const fail = message => { throw new ValidationError(message); };
const newUid = () => bytesToHex(crypto.getRandomValues(new Uint8Array(8)));
const rows = async statement => (await statement.all()).results || [];
export const ITEM_KINDS = ["slide", "announcement", "menu", "footer", "popup", "faq", "testimonial", "video", "block"];
const OWNER = ["owner"], CONTENT = ["owner", "editor"], SALES = ["owner", "sales"], ANY = ["owner", "editor", "sales"];
const MEDIA_IMAGE_LIMIT = 5 * 1024 * 1024, MEDIA_PDF_LIMIT = 15 * 1024 * 1024, CHUNK = 900 * 1024;
const RESERVED = new Set(["about", "admin", "api", "blog", "career", "contact", "css", "files", "fonts", "images", "index",
    "js", "media", "privacypolicy", "projects", "propertys", "robots", "sitemap", "uploads", "why-us", "404", "blog-post", "cms", "faqs", "terms", "disclaimer", "embed"]);

export function slugify(value) {
    return String(value || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
}
function slugOf(value, label = "Page address") {
    const slug = String(value || "").trim();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 100) fail(`${label} can use small letters, numbers and hyphens.`);
    return slug;
}
// Accepts JSON-like content from the CMS, with limits on size, depth and links.
function clean(value, depth = 0) {
    if (depth > 6) fail("This content is nested too deeply.");
    if (typeof value === "string") {
        if (value.length > 20000) fail("One of the fields is too long.");
        if (/^\s*(javascript|data|vbscript):/i.test(value)) fail("That kind of link is not allowed.");
        return value.trim();
    }
    if (value === null || typeof value === "boolean") return value;
    if (typeof value === "number") return Number.isFinite(value) ? value : 0;
    if (Array.isArray(value)) { if (value.length > 200) fail("There are too many entries in a list."); return value.map(v => clean(v, depth + 1)); }
    if (typeof value === "object") return Object.fromEntries(Object.entries(value).slice(0, 80).map(([k, v]) => [k.slice(0, 40), clean(v, depth + 1)]));
    return "";
}
async function log(env, user, action, subject = "") {
    await env.DB.prepare("INSERT INTO cms_activity (author, action, subject, created_at) VALUES (?, ?, ?, ?)")
        .bind(user.name || user.email, action, String(subject).slice(0, 200), now()).run();
}
async function addRedirect(env, from, to, note) {
    await env.DB.batch([
        env.DB.prepare("DELETE FROM cms_redirects WHERE from_path = ?").bind(to),
        env.DB.prepare("UPDATE cms_redirects SET to_path = ? WHERE to_path = ?").bind(to, from),
        env.DB.prepare(`INSERT INTO cms_redirects (from_path, to_path, note, created_at) VALUES (?, ?, ?, ?)
            ON CONFLICT(from_path) DO UPDATE SET to_path = excluded.to_path, note = excluded.note`).bind(from, to, note, now())
    ]);
}

/* ---------- projects ---------- */
export function projectOut(row) {
    const data = parse(row.data_json, {});
    return {
        uid: row.uid, slug: row.slug, name: row.name, city: row.city, type: row.property_type, developer: row.developer_name,
        rera: row.rera_number, reraStatus: row.rera_status, reraReason: row.rera_reason, reraDocument: row.rera_document,
        hold: row.hold_note, approvedAt: row.approved_at, approvedBy: row.approved_by, archived: Boolean(row.archived_at),
        featured: Boolean(row.featured), sort: row.sort_order, status: row.status, updatedAt: row.updated_at, data
    };
}
export function projectChecks(p) {
    const photos = p.data.gallery || [];
    return [
        { key: "developer", label: "Developer is named", ok: Boolean(p.developer), must: true },
        { key: "city", label: "City is set", ok: Boolean(p.city), must: true },
        { key: "type", label: "Property type is set", ok: Boolean(p.type), must: true },
        { key: "photos", label: "At least four photos", ok: photos.length >= 4, must: true },
        { key: "approved", label: "Owner approved the facts", ok: Boolean(p.approvedAt), must: true },
        { key: "rera", label: "RERA number, or reason and document", ok: Boolean(p.rera) || (p.reraStatus === "exempt" && Boolean(p.reraReason) && Boolean(p.reraDocument)), must: true },
        { key: "hold", label: "No hold note", ok: !p.hold, must: true },
        { key: "alt", label: "Main photo has alt text", ok: Boolean(photos[0]?.alt), must: false },
        { key: "seo", label: "Search description is written", ok: Boolean(p.data.seoD), must: false }
    ];
}
const projectRow = (env, slug) => env.DB.prepare("SELECT * FROM cms_projects WHERE slug = ? AND status <> 'deleted'").bind(slug).first();
async function saveProject(env, user, body, existing) {
    const data = clean(body.data || {});
    const before = existing ? projectOut(existing) : null;
    const p = {
        name: text(body.name || "", "Project name", 120, { required: true }),
        slug: slugOf(body.slug || slugify(body.name)), city: text(body.city || "", "City", 60), type: text(body.type || "", "Property type", 60),
        developer: text(body.developer || "", "Developer", 160), rera: text(body.rera || "", "RERA number", 60),
        reraStatus: ["", "registered", "exempt", "unconfirmed"].includes(body.reraStatus || "") ? body.reraStatus || "" : fail("Choose a RERA status."),
        reraReason: text(body.reraReason || "", "Exemption reason", 2000), reraDocument: text(body.reraDocument || "", "Supporting document", 300),
        hold: text(body.hold || "", "Hold note", 2000), featured: body.featured ? 1 : 0, sort: Math.max(0, Math.min(9999, Math.trunc(Number(body.sort)) || 0)), data
    };
    data.gallery = (Array.isArray(data.gallery) ? data.gallery : []).filter(g => g && /^\/(images|media|uploads)\//.test(g.src)).slice(0, 40);
    if (["owner"].indexOf(user.role) < 0 && before) {
        // Only the owner can lift a hold or change legal details once they are recorded.
        for (const key of ["hold", "rera", "reraStatus", "reraReason", "reraDocument"]) if (before[key] && before[key] !== p[key]) fail("Only the owner can change RERA details and hold notes.");
    }
    if (!before || p.slug !== before.slug) {
        if (["jaipur", "navi-mumbai", "ajmer"].includes(p.slug) || await env.DB.prepare("SELECT 1 FROM cms_projects WHERE slug = ? UNION SELECT 1 FROM cms_categories WHERE kind = 'project' AND slug = ?").bind(p.slug, p.slug).first()) fail("That page address is already used.");
    }
    const checked = { ...p, approvedAt: before?.approvedAt || "" };
    // A live project cannot be saved into a state that breaks a rule it met before.
    if (before?.status === "published") {
        const was = Object.fromEntries(projectChecks(before).map(c => [c.key, c.ok]));
        const broken = projectChecks(checked).find(c => c.must && !c.ok && was[c.key]);
        if (broken) fail(`This project is live, so it still needs: ${broken.label}. Unpublish it first if you want to change that.`);
    }
    const photos = data.gallery.map(g => g.src);
    const values = [p.slug, p.name, slugify(p.city) || "other", p.city, data.place || "", data.place || "", data.line || "", data.about || "", data.seoT || "", String(data.seoD || "").slice(0, 320),
        photos[0] || "", JSON.stringify(photos), data.plan || "", JSON.stringify((data.am || []).map(label => ({ label, icon: "bi-check-circle" }))),
        data.yt ? `https://www.youtube.com/watch?v=${data.yt}` : "", `/projects/${p.slug}`, p.featured, p.sort, now(), p.city, p.type, p.developer, p.rera, p.reraStatus, p.reraReason, p.reraDocument, p.hold, JSON.stringify(data)];
    const columns = ["slug", "name", "category", "location_label", "banner_label", "location", "summary", "description", "page_title", "seo_description", "card_image", "gallery_json", "layout_image", "amenities_json",
        "video_url", "page_path", "featured", "sort_order", "updated_at", "city", "property_type", "developer_name", "rera_number", "rera_status", "rera_reason", "rera_document", "hold_note", "data_json"];
    if (existing) {
        await env.DB.prepare(`UPDATE cms_projects SET ${columns.map(c => `${c} = ?`).join(", ")} WHERE slug = ?`).bind(...values, existing.slug).run();
        if (p.slug !== existing.slug && existing.status === "published") await addRedirect(env, `/projects/${existing.slug}`, `/projects/${p.slug}`, "Project address changed");
    } else {
        await env.DB.prepare(`INSERT INTO cms_projects (${columns.join(", ")}, status, uid) VALUES (${columns.map(() => "?").join(", ")}, 'draft', ?)`).bind(...values, newUid()).run();
    }
    await log(env, user, existing ? "Saved project" : "Created project", p.name);
    return p.slug;
}
async function projectAction(env, user, row, action) {
    const p = projectOut(row);
    if (action === "publish") {
        const missing = projectChecks(p).filter(c => c.must && !c.ok).map(c => c.label);
        if (missing.length) return json({ error: "This project is not ready to publish.", missing }, 422);
        await env.DB.prepare("UPDATE cms_projects SET status = 'published', archived_at = '', updated_at = ? WHERE slug = ?").bind(now(), p.slug).run();
    } else if (action === "unpublish") await env.DB.prepare("UPDATE cms_projects SET status = 'draft', updated_at = ? WHERE slug = ?").bind(now(), p.slug).run();
    else if (action === "archive") await env.DB.prepare("UPDATE cms_projects SET status = 'draft', archived_at = ?, updated_at = ? WHERE slug = ?").bind(now(), now(), p.slug).run();
    else if (action === "restore") await env.DB.prepare("UPDATE cms_projects SET archived_at = '', updated_at = ? WHERE slug = ?").bind(now(), p.slug).run();
    else if (action === "approve") {
        if (user.role !== "owner") return json({ error: "Only the owner can approve project facts." }, 403);
        await env.DB.prepare("UPDATE cms_projects SET approved_at = ?, approved_by = ?, updated_at = ? WHERE slug = ?").bind(now(), user.name || user.email, now(), p.slug).run();
    } else if (action === "duplicate") {
        let slug = `${p.slug}-copy`.slice(0, 95), n = 1;
        while (await projectRow(env, slug) || await env.DB.prepare("SELECT 1 FROM cms_projects WHERE slug = ?").bind(slug).first()) slug = `${p.slug}-copy-${++n}`.slice(0, 95);
        await saveProject(env, user, { ...p, slug, name: `${p.name} (copy)`, featured: false }, null);
        return json({ slug }, 201);
    } else return null;
    await log(env, user, { publish: "Published project", unpublish: "Unpublished project", archive: "Archived project", restore: "Restored project", approve: "Approved facts for" }[action], p.name);
    return json({ ok: true, linkedFrom: ["archive", "unpublish"].includes(action) ? await linkedFrom(env, `cms:project:${p.uid}`) : [] });
}

/* ---------- posts ---------- */
export function postOut(row) {
    return {
        uid: row.uid, slug: row.slug, title: row.title, excerpt: row.excerpt, category: row.category, image: row.featured_image.replace(/^\/+/, "/"), date: row.published_at,
        state: row.archived_at ? "archived" : row.status === "published" ? "published" : row.scheduled_for ? "scheduled" : "draft",
        author: row.author, featured: Boolean(row.featured), scheduledFor: row.scheduled_for, locked: Boolean(row.locked), updatedAt: row.updated_at, data: parse(row.data_json, {})
    };
}
const postRow = (env, uid) => env.DB.prepare("SELECT * FROM cms_blog_posts WHERE uid = ?").bind(uid).first();
const isDay = v => /^\d{4}-\d{2}-\d{2}$/.test(v || "") && !Number.isNaN(Date.parse(v));
async function savePost(env, user, body, existing) {
    const title = text(body.title || "", "Title", 180, { required: true });
    const slug = slugOf(body.slug || slugify(title)), data = clean(body.data || {});
    if (!isDay(body.date)) fail("Choose a publication date.");
    if (String(body.content || "").length > 200000) fail("This article is too long to save.");
    const content = await cleanHtml(String(body.content || ""));
    if (existing && slug !== existing.slug && existing.locked && !body.changeAddress) fail("This address is locked because the article has been published.");
    if ((!existing || slug !== existing.slug) && await env.DB.prepare("SELECT 1 FROM cms_blog_posts WHERE slug = ?").bind(slug).first()) fail("Another article already uses that page address.");
    const image = String(body.image || "");
    if (image && !/^\/(images|media|uploads)\/[\w./-]+$/.test(image)) fail("Choose the featured image from the media library.");
    const values = [slug, title, text(body.excerpt || "", "Summary", 600), content, text(body.category || "", "Category", 80), image, body.date, now(), text(body.author || "Raj Real Estate", "Author", 80), body.featured ? 1 : 0, JSON.stringify(data)];
    const uid = existing?.uid || newUid();
    if (existing) {
        await env.DB.prepare(`UPDATE cms_blog_posts SET slug = ?, title = ?, excerpt = ?, content = ?, category = ?, featured_image = ?, published_at = ?, updated_at = ?, author = ?, featured = ?, data_json = ? WHERE uid = ?`).bind(...values, uid).run();
        if (slug !== existing.slug && existing.locked) await addRedirect(env, `/blog/${existing.slug}`, `/blog/${slug}`, "Article address changed");
    } else {
        await env.DB.prepare(`INSERT INTO cms_blog_posts (slug, title, excerpt, content, category, featured_image, published_at, updated_at, author, featured, data_json, status, created_at, uid) VALUES (${values.map(() => "?").join(", ")}, 'draft', ?, ?)`).bind(...values, now(), uid).run();
    }
    await log(env, user, existing ? "Saved article" : "Created article", title);
    return uid;
}
async function postAction(env, user, row, action, body) {
    const set = (sql, ...v) => env.DB.prepare(`UPDATE cms_blog_posts SET ${sql}, updated_at = ? WHERE uid = ?`).bind(...v, now(), row.uid).run();
    if (["publish", "schedule"].includes(action)) {
        const missing = [[row.excerpt, "Summary"], [row.category, "Category"], [row.featured_image, "Featured image"], [row.content.replace(/<[^>]+>/g, "").trim(), "Article text"]].filter(x => !x[0]).map(x => x[1]);
        if (missing.length) return json({ error: "This article is not ready yet.", missing }, 422);
    }
    if (action === "publish") await set("status = 'published', scheduled_for = '', archived_at = '', locked = 1");
    else if (action === "schedule") {
        const at = Date.parse(body.at);
        if (Number.isNaN(at) || at <= Date.now()) return json({ error: "Choose a date and time in the future." }, 400);
        await set("status = 'draft', archived_at = '', scheduled_for = ?", new Date(at).toISOString());
    } else if (action === "unpublish") await set("status = 'draft', scheduled_for = ''");
    else if (action === "archive") await set("status = 'draft', scheduled_for = '', archived_at = ?", now());
    else if (action === "restore") await set("archived_at = ''");
    else if (action === "duplicate") {
        let slug = `${row.slug}-copy`.slice(0, 95), n = 1;
        while (await env.DB.prepare("SELECT 1 FROM cms_blog_posts WHERE slug = ?").bind(slug).first()) slug = `${row.slug}-copy-${++n}`.slice(0, 95);
        const p = postOut(row);
        return json({ uid: await savePost(env, user, { ...p, title: `${p.title} (copy)`, slug, content: contentHtml(row.content), featured: false }, null) }, 201);
    } else return null;
    await log(env, user, { publish: "Published article", schedule: "Scheduled article", unpublish: "Unpublished article", archive: "Archived article", restore: "Restored article" }[action], row.title);
    return json({ ok: true, linkedFrom: ["archive", "unpublish"].includes(action) ? await linkedFrom(env, `cms:post:${row.uid}`) : [] });
}

/* ---------- built pages ---------- */
export const TEMPLATES = ["City", "Location", "Service", "Project", "Campaign", "Information"];
export const SECTION_KINDS = ["hero", "text", "imgtext", "projects", "faq", "video", "map", "form", "cta", "articles", "code", "block"];
const pageOut = row => ({ uid: row.uid, slug: row.slug, title: row.title, template: row.template, sections: parse(row.sections_json, []), data: parse(row.data_json, {}), status: row.status, state: row.archived_at ? "archived" : row.status === "published" ? "published" : parse(row.data_json, {}).scheduledFor ? "scheduled" : "draft", scheduledFor: parse(row.data_json, {}).scheduledFor || "", archived: Boolean(row.archived_at), locked: Boolean(row.locked), updatedAt: row.updated_at });
const pageRow = (env, uid) => env.DB.prepare("SELECT * FROM cms_built_pages WHERE uid = ?").bind(uid).first();
// Rich text is cleaned, and custom code is checked, before anything is stored. Only the owner may add or change custom code.
async function cleanSection(user, section, before, trusted) {
    const s = { ...section };
    if (typeof s.html === "string") s.html = await cleanHtml(s.html);
    if (s.k === "block" && !/^\d+$/.test(String(s.ref || ""))) s.ref = "";
    if (s.k !== "code") { delete s.code; delete s.css; delete s.js; return s; }
    const same = x => x?.k === "code" && ["code", "css", "js"].every(k => (x[k] || "") === (s[k] || ""));
    if (trusted || before.some(same)) return s;
    if (user.role !== "owner") fail("Only the owner can add or change custom code.");
    const problems = [...checkMarkup(s.code), ...checkCss(s.css), ...checkScript(s.js)];
    if (problems.length) throw Object.assign(new ValidationError("The custom code has a problem, so nothing was saved."), { problems });
    s.code = await cleanCode(s.code || "");
    return s;
}
async function savePage(env, user, body, existing, trusted = false) {
    const title = text(body.title || "", "Page title", 160, { required: true }), slug = slugOf(body.slug || slugify(title));
    if (RESERVED.has(slug)) fail("That page address is used by the website. Choose another.");
    if (!TEMPLATES.includes(body.template)) fail("Choose a template.");
    if ((!existing || slug !== existing.slug) && await env.DB.prepare("SELECT 1 FROM cms_built_pages WHERE slug = ?").bind(slug).first()) fail("Another page already uses that address.");
    let sections = clean(body.sections || []);
    if (!Array.isArray(sections) || sections.length > 60 || sections.some(s => !SECTION_KINDS.includes(s?.k))) fail("One of the sections is not recognised.");
    const before = existing ? parse(existing.sections_json, []) : [], data = clean(body.data || {}), was = existing ? parse(existing.data_json, {}) : {};
    sections = await Promise.all(sections.map(s => cleanSection(user, s, before, trusted)));
    if (data.canon && !/^https:\/\/[^\s]+$/.test(data.canon)) fail("The canonical address must start with https://");
    delete data.scheduledFor; if (was.scheduledFor) data.scheduledFor = was.scheduledFor;
    const uid = existing?.uid || newUid();
    await env.DB.prepare(`INSERT INTO cms_built_pages (uid, slug, title, template, sections_json, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(uid) DO UPDATE SET slug = excluded.slug, title = excluded.title, template = excluded.template, sections_json = excluded.sections_json, data_json = excluded.data_json, updated_at = excluded.updated_at`)
        .bind(uid, slug, title, body.template, JSON.stringify(sections), JSON.stringify(data), now()).run();
    if (existing?.locked && slug !== existing.slug) await addRedirect(env, `/${existing.slug}`, `/${slug}`, "Page address changed");
    await log(env, user, existing ? "Saved page" : "Created page", title);
    return uid;
}

/* ---------- links, media ---------- */
async function linkedFrom(env, ref) {
    const like = `%${ref}%`;
    const [a, b, c, d] = await env.DB.batch([
        env.DB.prepare("SELECT title FROM cms_blog_posts WHERE content LIKE ? AND archived_at = ''").bind(like),
        env.DB.prepare("SELECT title FROM cms_built_pages WHERE sections_json LIKE ? AND archived_at = ''").bind(like),
        env.DB.prepare("SELECT kind || ': ' || title AS title FROM cms_items WHERE data_json LIKE ? AND status = 'published'").bind(like),
        env.DB.prepare("SELECT name AS title FROM cms_projects WHERE data_json LIKE ? AND archived_at = ''").bind(like)
    ]);
    return [a, b, c, d].flatMap(r => (r.results || []).map(x => x.title));
}
async function mediaUses(env, path) {
    const like = `%${path}%`;
    const checks = [["cms_projects", "name", "data_json"], ["cms_blog_posts", "title", "content || featured_image || data_json"], ["cms_built_pages", "title", "sections_json || data_json"], ["cms_items", "title", "data_json"], ["cms_projects", "name", "rera_document"], ["cms_categories", "name", "image"]];
    const found = await env.DB.batch(checks.map(([t, n, c]) => env.DB.prepare(`SELECT ${n} AS n FROM ${t} WHERE ${c} LIKE ? LIMIT 20`).bind(like)));
    return [...new Set(found.flatMap(r => (r.results || []).map(x => x.n)))];
}
function fileKind(bytes) {
    const image = IMAGE_TYPES.find(t => t.signature(bytes));
    if (image) return { mime: image.type, ext: image.extension, limit: MEDIA_IMAGE_LIMIT };
    if (bytes.length > 8 && new TextDecoder().decode(bytes.subarray(0, 5)) === "%PDF-") return { mime: "application/pdf", ext: "pdf", limit: MEDIA_PDF_LIMIT };
    return null;
}
async function storeMedia(env, id, path, bytes, mime) {
    if (env.MEDIA) { await env.MEDIA.put(path.slice(1), bytes, { httpMetadata: { contentType: mime } }); return "r2"; }
    // One statement at a time keeps each request to the database under its size limit.
    for (let n = 0; n * CHUNK < bytes.length; n += 1) {
        await env.DB.prepare("INSERT OR REPLACE INTO cms_media_chunks (media_id, n, data) VALUES (?, ?, ?)").bind(id, n, bytes.slice(n * CHUNK, (n + 1) * CHUNK)).run();
    }
    await env.DB.prepare("DELETE FROM cms_media_chunks WHERE media_id = ? AND n >= ?").bind(id, Math.ceil(bytes.length / CHUNK)).run();
    return "d1";
}
async function upload(request, env, user, existing) {
    if (Number(request.headers.get("content-length") || 0) > MEDIA_PDF_LIMIT + 200000) return json({ error: "This file is too large. Images can be up to 5 MB and PDFs up to 15 MB." }, 413);
    let form; try { form = await request.formData(); } catch { return json({ error: "Choose a file to upload." }, 400); }
    const file = form.get("file");
    if (!file || typeof file.arrayBuffer !== "function" || !file.size) return json({ error: "Choose a file to upload." }, 400);
    if (file.size > MEDIA_PDF_LIMIT) return json({ error: "This file is too large. Images can be up to 5 MB and PDFs up to 15 MB." }, 413);
    const bytes = new Uint8Array(await file.arrayBuffer()), kind = fileKind(bytes);
    if (!kind) return json({ error: "Only PNG, JPEG, WebP, GIF and PDF files can be uploaded." }, 415);
    if (bytes.length > kind.limit) return json({ error: "Images can be up to 5 MB." }, 413);
    if (existing && existing.mime !== kind.mime) return json({ error: "Replace the file with one of the same type." }, 400);
    const name = String(file.name || "file").slice(0, 120), base = slugify(name.replace(/\.[^.]+$/, "")).slice(0, 60) || "file";
    let id = existing?.id, path = existing?.path;
    if (!existing) {
        path = `/media/${newUid()}/${base}.${kind.ext}`;
        id = (await env.DB.prepare("INSERT INTO cms_media (path, filename, mime, size, alt, caption, project_slug, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id")
            .bind(path, name, kind.mime, bytes.length, String(form.get("alt") || "").slice(0, 300), String(form.get("caption") || "").slice(0, 300), String(form.get("project") || "").slice(0, 100), now()).first()).id;
    }
    try {
        const storage = await storeMedia(env, id, path, bytes, kind.mime);
        await env.DB.prepare("UPDATE cms_media SET storage = ?, size = ?, version = version + ? WHERE id = ?").bind(storage, bytes.length, existing ? 1 : 0, id).run();
    } catch (error) {
        if (!existing) await env.DB.batch([env.DB.prepare("DELETE FROM cms_media_chunks WHERE media_id = ?").bind(id), env.DB.prepare("DELETE FROM cms_media WHERE id = ?").bind(id)]);
        console.error("Media storage failed:", error?.name);
        return json({ error: "The file could not be stored. Please try again." }, 503);
    }
    await log(env, user, existing ? "Replaced file" : "Uploaded file", name);
    return json({ media: await env.DB.prepare("SELECT * FROM cms_media WHERE id = ?").bind(id).first() }, existing ? 200 : 201);
}

/* ---------- leads ---------- */
const LEAD_FIELDS = "i.id, i.name, i.phone, i.email, i.message, i.budget, i.project_name, i.project_slug, i.location, i.source_form, i.source_page, i.status, i.lead_stage, i.submitted_at, i.country_code, i.landing_page, i.referrer, i.utm_source, i.utm_medium, i.utm_campaign, i.utm_term, i.utm_content, i.click_id, i.first_visit_at, i.consent_text, i.consent_at, i.assigned_to, i.follow_up_on, i.notify_status, i.brochure_file, COALESCE(NULLIF(a.name, ''), a.email, '') AS assignee, (SELECT COUNT(*) FROM inquiries d WHERE i.phone_digits <> '' AND substr(d.phone_digits, -10) = substr(i.phone_digits, -10)) AS same_phone";
function leadFilter(url) {
    const q = url.searchParams, where = [], values = [], add = (sql, ...v) => { where.push(sql); values.push(...v); };
    const search = (q.get("q") || "").trim().slice(0, 100);
    if (search) { const like = `%${search.replace(/[%_]/g, "")}%`; add("(i.name LIKE ? OR i.phone LIKE ? OR i.email LIKE ? OR i.project_name LIKE ?)", like, like, like, like); }
    if (q.get("stage")) add("i.lead_stage = ?", q.get("stage"));
    if (q.get("project")) add("(i.project_slug = ? OR i.project_name = (SELECT name FROM cms_projects WHERE slug = ?))", q.get("project"), q.get("project"));
    if (q.get("city")) add("(i.location = ? OR i.project_slug IN (SELECT slug FROM cms_projects WHERE city = ?) OR i.project_name IN (SELECT name FROM cms_projects WHERE city = ?))", q.get("city"), q.get("city"), q.get("city"));
    if (q.get("source")) add("(CASE WHEN i.utm_source <> '' THEN i.utm_source ELSE i.source_form END) = ?", q.get("source"));
    if (q.get("who")) q.get("who") === "none" ? add("i.assigned_to IS NULL") : add("i.assigned_to = ?", Number(q.get("who")) || 0);
    if (q.get("due")) add("i.follow_up_on <> '' AND i.follow_up_on <= ?", day());
    if (isDay(q.get("from"))) add("i.submitted_at >= ?", new Date(`${q.get("from")}T00:00:00+05:30`).toISOString());
    if (isDay(q.get("to"))) add("i.submitted_at < ?", new Date(Date.parse(`${q.get("to")}T00:00:00+05:30`) + 86400000).toISOString());
    return { sql: where.length ? `WHERE ${where.join(" AND ")}` : "", values };
}
const csvCell = value => { let v = String(value ?? ""); if (/^[\s]*[=+\-@\t\r]/.test(v)) v = `'${v}`; return `"${v.replace(/"/g, '""')}"`; };
const event = (env, user, id, kind, body) => env.DB.prepare("INSERT INTO inquiry_events (inquiry_id, kind, body, author, created_at) VALUES (?, ?, ?, ?, ?)").bind(id, kind, body, user.name || user.email, now());

/* ---------- passwords ---------- */
export async function hashPassword(password) {
    const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16))), e = new TextEncoder();
    return { salt, hash: bytesToHex(await scrypt(e.encode(password), e.encode(salt), 16384, 8, 1, 64)) };
}
function strongPassword(value, email) {
    if (typeof value !== "string" || value.length < 12 || value.length > 200) fail("Use at least 12 characters.");
    if (value.toLowerCase().includes(String(email).split("@")[0].toLowerCase()) || new Set(value).size < 6) fail("Choose a password that is harder to guess.");
    return value;
}

/* ---------- routes ---------- */
const SETTING_RULES = { officeAddress: 500, phone: 40, whatsapp: 40, email: 160, businessHours: 160, instagram: 300, facebook: 300, youtube: 300, linkedin: 300, agentReraLabel: 120, agentReraNumber: 80, heroSeconds: 3, contactButtons: 5, contactSide: 5, gtmId: 100, pixelId: 100, ga4Id: 100, footerText: 400, footerIntro: 600, footerDisclaimer: 900, ctaVisit: 40, ctaWhatsapp: 40, ctaCall: 40, waText: 240, defaultSocialImage: 300, seoTitleSuffix: 60 };
async function route(request, env, user, s, url) {
    const m = request.method, DB = env.DB, can = roles => roles.includes(user.role), no = () => json({ error: "Your role does not allow this." }, 403);
    const body = () => readJson(request);
    const [a, b, c] = s;

    if (a === "me" && m === "GET") return json({ user: { id: user.id, email: user.email, name: user.name, role: user.role, mustChangePassword: Boolean(user.must_change_password) } });
    if (a === "password" && m === "POST") {
        const v = await body(), row = await DB.prepare("SELECT password_salt, password_hash FROM admins WHERE id = ?").bind(user.id).first();
        if (typeof v.current !== "string" || v.current.length > 256 || !await verifyPassword(v.current, row.password_salt, row.password_hash)) return json({ error: "The current password is not correct." }, 400);
        if (v.next === v.current) fail("Choose a password you have not used here before.");
        const h = await hashPassword(strongPassword(v.next, user.email));
        await DB.batch([DB.prepare("UPDATE admins SET password_salt = ?, password_hash = ?, must_change_password = 0 WHERE id = ?").bind(h.salt, h.hash, user.id), DB.prepare("DELETE FROM cms_sessions WHERE admin_id = ? AND token_hash <> ?").bind(user.id, await hashToken(cookieValue(request, SESSION_COOKIE)))]);
        await log(env, user, "Changed own password");
        return json({ ok: true });
    }
    if (user.must_change_password) return json({ error: "Choose a new password first.", mustChangePassword: true }, 403);

    if (a === "summary" && m === "GET") {
        const out = { role: user.role };
        if (can(SALES)) {
            const [stages, latest, due, sources] = await DB.batch([DB.prepare("SELECT lead_stage k, COUNT(*) n FROM inquiries GROUP BY 1"), DB.prepare("SELECT id, name, project_name, lead_stage, submitted_at FROM inquiries ORDER BY submitted_at DESC LIMIT 5"), DB.prepare("SELECT id, name, project_name, lead_stage, follow_up_on FROM inquiries WHERE follow_up_on <> '' ORDER BY follow_up_on LIMIT 8"), DB.prepare("SELECT CASE WHEN utm_source <> '' THEN utm_source ELSE source_form END k, COUNT(*) n FROM inquiries GROUP BY 1 ORDER BY n DESC LIMIT 6")]);
            Object.assign(out, { stages: Object.fromEntries(stages.results.map(r => [r.k, r.n])), latest: latest.results, due: due.results, sources: sources.results });
        }
        if (can(CONTENT)) {
            const [p, posts, pages, media] = await DB.batch([DB.prepare("SELECT * FROM cms_projects WHERE status <> 'deleted' AND archived_at = ''"), DB.prepare("SELECT uid, title, status, scheduled_for, data_json FROM cms_blog_posts WHERE archived_at = ''"), DB.prepare("SELECT uid, title, status FROM cms_built_pages WHERE archived_at = ''"), DB.prepare("SELECT COUNT(*) n FROM cms_media WHERE alt = '' AND mime LIKE 'image/%'")]);
            out.projects = p.results.map(projectOut).map(x => ({ slug: x.slug, name: x.name, status: x.status, hold: x.hold, missing: projectChecks(x).filter(k => !k.ok).map(k => k.label), seo: Boolean(x.data.seoD) }));
            out.posts = posts.results.map(x => ({ uid: x.uid, title: x.title, status: x.scheduled_for ? "scheduled" : x.status })); out.pages = pages.results; out.mediaNoAlt = media.results[0].n;
        }
        if (can(OWNER)) out.activity = await rows(DB.prepare("SELECT author, action, subject, created_at FROM cms_activity ORDER BY id DESC LIMIT 8"));
        return json(out);
    }

    if (a === "items") {
        if (!can(CONTENT)) return no();
        if (m === "GET") return json({ items: (await rows(DB.prepare("SELECT * FROM cms_items WHERE kind = ? ORDER BY sort_order, id").bind(url.searchParams.get("kind") || ""))).map(r => ({ id: r.id, title: r.title, status: r.status, starts: r.starts_on, ends: r.ends_on, data: parse(r.data_json, {}) })) });
        if (b === "order" && m === "POST") { const v = await body(); await DB.batch((v.ids || []).slice(0, 200).map((id, i) => DB.prepare("UPDATE cms_items SET sort_order = ? WHERE id = ? AND kind = ?").bind(i, Number(id), String(v.kind)))); await log(env, user, "Reordered", v.kind); return json({ ok: true }); }
        if ((m === "POST" && !b) || (m === "PUT" && b)) {
            const v = await body(); let data = clean(v.data || {});
            if (!ITEM_KINDS.includes(v.kind)) fail("This kind of content is not recognised.");
            if (!["published", "draft", "archived"].includes(v.status)) fail("Choose a status.");
            if ((v.starts && !isDay(v.starts)) || (v.ends && !isDay(v.ends))) fail("Check the dates.");
            if (v.kind === "block") {
                if (!SECTION_KINDS.includes(data.k) || data.k === "block") fail("Choose what kind of section this is.");
                const old = b && await DB.prepare("SELECT data_json FROM cms_items WHERE id = ? AND kind = 'block'").bind(Number(b)).first();
                data = await cleanSection(user, data, old ? [parse(old.data_json, {})] : []);
                if (b && v.status !== "published") { const used = (await rows(DB.prepare("SELECT title FROM cms_built_pages WHERE sections_json LIKE ? AND archived_at = ''").bind(`%"ref":"${Number(b)}"%`))).map(x => x.title); if (used.length) fail(`Pages still use this section: ${used.slice(0, 4).join(", ")}. Remove it there first.`); }
            }
            if (v.kind === "testimonial" && v.status === "published" && (!data.consent || !data.consentNote)) fail("A testimonial needs the customer's consent, with a note of when and how it was given, before it can be published.");
            if (v.kind === "testimonial" && /\d[\d\s-]{8,}\d/.test(`${data.text} ${v.title} ${data.place}`)) fail("Remove the phone number from this testimonial.");
            if (v.kind === "video" && !/^[\w-]{11}$/.test(data.id || "")) fail("Paste a YouTube link.");
            if (v.kind === "slide" && v.status === "published" && (!v.title || !data.img)) fail("A slide needs a heading and a desktop image.");
            const args = [text(v.title || "", "Title", 300), JSON.stringify(data), v.status, v.starts || "", v.ends || "", now()];
            let id = Number(b);
            if (b) { if (!(await DB.prepare("UPDATE cms_items SET title = ?, data_json = ?, status = ?, starts_on = ?, ends_on = ?, updated_at = ? WHERE id = ? AND kind = ?").bind(...args, id, v.kind).run()).meta.changes) return json({ error: "This item no longer exists." }, 404); }
            else id = (await DB.prepare("INSERT INTO cms_items (title, data_json, status, starts_on, ends_on, updated_at, kind, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM cms_items WHERE kind = ?)) RETURNING id").bind(...args, v.kind, v.kind).first()).id;
            await log(env, user, `Saved ${v.kind}`, v.title);
            return json({ id });
        }
    }

    if (a === "projects") {
        if (!can(CONTENT) && !(m === "GET" && !b)) return no();
        if (m === "GET" && !b) return json({ projects: (await rows(DB.prepare("SELECT * FROM cms_projects WHERE status <> 'deleted' ORDER BY sort_order, name"))).map(projectOut).map(p => can(CONTENT) ? { ...p, data: undefined, image: p.data.gallery?.[0]?.src || "", place: p.data.place || "", checks: projectChecks(p) } : { slug: p.slug, name: p.name, city: p.city }) });
        if (m === "POST" && !b) return json({ slug: await saveProject(env, user, await body(), null) }, 201);
        const row = b && await projectRow(env, b);
        if (!row) return json({ error: "Project not found." }, 404);
        if (m === "GET") { const p = projectOut(row); return json({ project: p, checks: projectChecks(p) }); }
        if (m === "PUT") return json({ slug: await saveProject(env, user, await body(), row) });
        if (m === "POST" && c) return await projectAction(env, user, row, c);
    }
    if (a === "posts") {
        if (!can(CONTENT)) return no();
        if (m === "GET" && !b) return json({ posts: (await rows(DB.prepare("SELECT * FROM cms_blog_posts ORDER BY published_at DESC, title"))).map(r => ({ ...postOut(r), content: contentHtml(r.content) })) });
        if (m === "POST" && !b) return json({ uid: await savePost(env, user, await body(), null) }, 201);
        const row = b && await postRow(env, b);
        if (!row) return json({ error: "Article not found." }, 404);
        if (m === "GET") return json({ post: { ...postOut(row), content: contentHtml(row.content) }, linkedFrom: await linkedFrom(env, `cms:post:${row.uid}`) });
        if (m === "PUT") return json({ uid: await savePost(env, user, await body(), row) });
        if (m === "POST" && c) return await postAction(env, user, row, c, c === "schedule" ? await body() : {});
    }
    if (a === "pages") {
        if (!can(CONTENT)) return no();
        if (m === "GET" && !b) return json({ pages: (await rows(DB.prepare("SELECT * FROM cms_built_pages ORDER BY title"))).map(pageOut), core: (await rows(DB.prepare("SELECT slug, path, label, seo_title, seo_description, content_json FROM cms_pages ORDER BY label"))).map(r => ({ ...r, content: parse(r.content_json, {}), content_json: undefined })) });
        if (b === "core" && c && m === "PUT") {
            const v = await body(), row = await DB.prepare("SELECT content_json FROM cms_pages WHERE slug = ?").bind(c).first();
            if (!row) return json({ error: "Page not found." }, 404);
            const fresh = clean(v.content || {});
            for (const k of Object.keys(fresh)) if (/Html$/.test(k)) fresh[k] = await cleanHtml(String(fresh[k] || ""));
            const content = { ...parse(row.content_json, {}), ...fresh };
            await DB.prepare("UPDATE cms_pages SET seo_title = ?, seo_description = ?, content_json = ?, updated_at = ? WHERE slug = ?").bind(text(v.seoTitle || "", "Search title", 200, { required: true }), text(v.seoDescription || "", "Search description", 320), JSON.stringify(content), now(), c).run();
            await log(env, user, "Saved page", c); return json({ ok: true });
        }
        if (m === "POST" && !b) return json({ uid: await savePage(env, user, await body(), null) }, 201);
        const row = b && await pageRow(env, b);
        if (!row) return json({ error: "Page not found." }, 404);
        if (m === "GET") return json({ page: pageOut(row) });
        if (m === "PUT") return json({ uid: await savePage(env, user, await body(), row) });
        if (m === "POST" && c) {
            const p = pageOut(row), sql = { publish: "status = 'published', locked = 1, archived_at = ''", schedule: "status = 'draft', locked = 1, archived_at = ''", unpublish: "status = 'draft'", archive: "status = 'draft', archived_at = datetime('now')", restore: "archived_at = ''" }[c];
            if (c === "duplicate") return json({ uid: await savePage(env, user, { ...p, slug: `${p.slug}-copy-${newUid().slice(0, 4)}`, title: `${p.title} (copy)`, data: { ...p.data, scheduledFor: undefined, canon: "" } }, null, true) }, 201);
            if (!sql) return null;
            if (["publish", "schedule"].includes(c)) {
                const missing = [!p.sections.length && "At least one section", !p.data.seoT && "Search title", !p.data.seoD && "Search description", p.sections.some(x => ["hero", "imgtext"].includes(x.k) && x.img && !x.alt) && "Alt text for each picture", p.sections.some(x => x.k === "block" && !x.ref) && "A choice for each reusable section", p.sections.some(x => x.b && ["hero", "cta"].includes(x.k) && !x.to) && "Where each button goes"].filter(Boolean);
                if (missing.length) return json({ error: "This page is not ready yet.", missing }, 422);
            }
            const data = { ...p.data }; delete data.scheduledFor;
            if (c === "schedule") { const at = Date.parse((await body()).at); if (Number.isNaN(at) || at <= Date.now()) return json({ error: "Choose a date and time in the future." }, 400); data.scheduledFor = new Date(at).toISOString(); }
            await DB.prepare(`UPDATE cms_built_pages SET ${sql}, data_json = ?, updated_at = ? WHERE uid = ?`).bind(JSON.stringify(data), now(), b).run();
            await log(env, user, { publish: "Published page", schedule: "Scheduled page", unpublish: "Unpublished page", archive: "Archived page", restore: "Restored page" }[c], p.title);
            return json({ ok: true, linkedFrom: ["archive", "unpublish"].includes(c) ? await linkedFrom(env, `cms:page:${b}`) : [] });
        }
    }
    if (a === "categories") {
        if (m === "GET") return json({ categories: await rows(DB.prepare("SELECT * FROM cms_categories ORDER BY kind, sort_order, name")) });
        if (!can(CONTENT)) return no();
        if (m === "PUT") {
            const v = await body(), name = text(v.name || "", "Name", 60, { required: true }), slug = slugOf(v.slug || slugify(name));
            if (!["project", "blog"].includes(v.kind)) fail("Choose where this category belongs.");
            if (v.kind === "project" && await DB.prepare("SELECT 1 FROM cms_projects WHERE slug = ?").bind(slug).first()) fail("A project already uses that address.");
            const old = await DB.prepare("SELECT name FROM cms_categories WHERE kind = ? AND slug = ?").bind(v.kind, slug).first();
            await DB.prepare(`INSERT INTO cms_categories (kind, name, slug, intro, seo_title, seo_description, image, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(kind, slug) DO UPDATE SET name = excluded.name, intro = excluded.intro, seo_title = excluded.seo_title, seo_description = excluded.seo_description, image = excluded.image, sort_order = excluded.sort_order`)
                .bind(v.kind, name, slug, text(v.intro || "", "Introduction", 1500), text(v.seoTitle || "", "Search title", 120), text(v.seoDescription || "", "Description", 320), clean(v.image || ""), Number(v.sort) || 0).run();
            if (old && old.name !== name) await DB.prepare(v.kind === "project" ? "UPDATE cms_projects SET city = ? WHERE city = ?" : "UPDATE cms_blog_posts SET category = ? WHERE category = ?").bind(name, old.name).run();
            await log(env, user, "Saved category", name); return json({ slug });
        }
        if (m === "DELETE" && b && c) {
            const row = await DB.prepare("SELECT name FROM cms_categories WHERE kind = ? AND slug = ?").bind(b, c).first();
            if (!row) return json({ error: "Category not found." }, 404);
            const used = await DB.prepare(b === "project" ? "SELECT COUNT(*) n FROM cms_projects WHERE city = ? AND status <> 'deleted'" : "SELECT COUNT(*) n FROM cms_blog_posts WHERE category = ?").bind(row.name).first();
            if (used.n) return json({ error: `${used.n} entries still use this category. Move them first.` }, 409);
            await DB.prepare("DELETE FROM cms_categories WHERE kind = ? AND slug = ?").bind(b, c).run(); await log(env, user, "Removed category", row.name); return json({ ok: true });
        }
    }
    if (a === "redirects") {
        if (!can(OWNER)) return no();
        if (m === "GET") return json({ redirects: await rows(DB.prepare("SELECT * FROM cms_redirects ORDER BY created_at DESC LIMIT 500")) });
        const v = await body();
        const from = String(v.from || "").trim().replace(/\/+$/, "").toLowerCase(), to = String(v.to || "").trim();
        if (!/^\/[^\s?#]+$/.test(from) || /^\/(admin|api)(\/|$)/.test(from)) fail("The old address must start with / and cannot be part of the admin area.");
        if (m === "POST") { if (!/^(\/(?!\/)|https:\/\/)[^\s]*$/.test(to) || to === from) fail("The new address must start with / or https://"); await addRedirect(env, from, to, "Added by hand"); await log(env, user, "Added redirect", `${from} to ${to}`); return json({ ok: true }); }
        if (m === "DELETE") { await DB.prepare("DELETE FROM cms_redirects WHERE from_path = ?").bind(from).run(); await log(env, user, "Removed redirect", from); return json({ ok: true }); }
    }
    if (a === "media") {
        if (!can(CONTENT)) return no();
        if (m === "GET" && !b) { const q = `%${(url.searchParams.get("q") || "").replace(/[%_]/g, "").slice(0, 60)}%`, page = Math.max(1, Number(url.searchParams.get("page")) || 1), type = url.searchParams.get("type") === "pdf" ? "application/pdf" : "%"; const [r, t] = await DB.batch([DB.prepare("SELECT * FROM cms_media WHERE (filename LIKE ? OR alt LIKE ? OR project_slug LIKE ?) AND mime LIKE ? ORDER BY id DESC LIMIT 60 OFFSET ?").bind(q, q, q, type, (page - 1) * 60), DB.prepare("SELECT COUNT(*) n FROM cms_media WHERE (filename LIKE ? OR alt LIKE ? OR project_slug LIKE ?) AND mime LIKE ?").bind(q, q, q, type)]); return json({ media: r.results, total: t.results[0].n, page, storage: env.MEDIA ? "r2" : "d1" }); }
        if (m === "POST" && !b) return await upload(request, env, user, null);
        const row = b && await DB.prepare("SELECT * FROM cms_media WHERE id = ?").bind(Number(b)).first();
        if (!row) return json({ error: "File not found." }, 404);
        if (m === "GET") return json({ media: row, uses: await mediaUses(env, row.path) });
        if (m === "PUT") { const v = await body(); await DB.prepare("UPDATE cms_media SET alt = ?, caption = ?, project_slug = ? WHERE id = ?").bind(text(v.alt || "", "Alt text", 300), text(v.caption || "", "Caption", 300), text(v.project || "", "Project", 100), row.id).run(); return json({ ok: true }); }
        if (m === "POST" && c === "replace") return row.storage === "site" ? json({ error: "This picture came with the website. Upload a new one and choose it instead." }, 409) : await upload(request, env, user, row);
        if (m === "DELETE") {
            const uses = await mediaUses(env, row.path); if (uses.length) return json({ error: `Still used by: ${uses.slice(0, 5).join(", ")}. Remove it there first.` }, 409);
            if (row.storage === "site") return json({ error: "This picture came with the website and cannot be deleted here." }, 409);
            if (row.storage === "r2" && env.MEDIA) await env.MEDIA.delete(row.path.slice(1));
            await DB.batch([DB.prepare("DELETE FROM cms_media_chunks WHERE media_id = ?").bind(row.id), DB.prepare("DELETE FROM cms_media WHERE id = ?").bind(row.id)]);
            await log(env, user, "Deleted file", row.filename); return json({ ok: true });
        }
    }
    if (a === "links" && m === "GET") {
        if (!can(CONTENT)) return no();
        const [p, posts, pages] = await DB.batch([DB.prepare("SELECT uid, name AS title, city AS note, 'project' AS kind, status FROM cms_projects WHERE status <> 'deleted' AND archived_at = ''"), DB.prepare("SELECT uid, title, category AS note, 'post' AS kind, status FROM cms_blog_posts WHERE archived_at = ''"), DB.prepare("SELECT uid, title, template AS note, 'page' AS kind, status FROM cms_built_pages WHERE archived_at = ''")]);
        const fixed = [["Home", "/"], ["All projects", "/projects"], ["About us", "/about"], ["Why choose us", "/why-us"], ["Blog", "/blog"], ["Contact", "/contact"], ["Career", "/career"], ["Riyasat projects", "/Propertys/"], ["Questions buyers ask", "/faqs"], ["Property disclaimer", "/disclaimer"], ["Terms and conditions", "/terms"]], cities = await rows(DB.prepare("SELECT name, slug FROM cms_categories WHERE kind = 'project' ORDER BY sort_order"));
        return json({ links: [...[...p.results, ...posts.results, ...pages.results].map(r => ({ href: `cms:${r.kind}:${r.uid}`, title: r.title, note: r.note, kind: r.kind, live: r.status === "published" })), ...fixed.map(([title, href]) => ({ href, title, kind: "page", note: "Website page", live: true })), ...cities.map(x => ({ href: `/projects/${x.slug}`, title: `Projects in ${x.name}`, kind: "page", note: "City page", live: true }))] });
    }

    if (a === "leads") {
        if (!can(SALES)) return no();
        if (b === "export" && m === "POST") {
            if (!can(OWNER)) return no();
            const f = leadFilter(url), list = await rows(DB.prepare(`SELECT ${LEAD_FIELDS} FROM inquiries i LEFT JOIN admins a ON a.id = i.assigned_to ${f.sql} ORDER BY i.submitted_at DESC LIMIT 10000`).bind(...f.values));
            const cols = [["Received", "submitted_at"], ["Name", "name"], ["Phone", "phone"], ["Email", "email"], ["Project", "project_name"], ["Location", "location"], ["Budget", "budget"], ["Message", "message"], ["Stage", "lead_stage"], ["Assigned to", "assignee"], ["Follow up", "follow_up_on"], ["Form", "source_form"], ["Brochure", "brochure_file"], ["Page", "source_page"], ["Landing page", "landing_page"], ["Referrer", "referrer"], ["UTM source", "utm_source"], ["UTM medium", "utm_medium"], ["UTM campaign", "utm_campaign"], ["Click ID", "click_id"], ["Consent at", "consent_at"]];
            await log(env, user, "Exported enquiries", `${list.length} rows`);
            return new Response("\ufeff" + [cols.map(x => csvCell(x[0])).join(","), ...list.map(r => cols.map(x => csvCell(x[1] === "lead_stage" ? STAGES[r.lead_stage] || r.lead_stage : r[x[1]])).join(","))].join("\r\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="enquiries-${day()}.csv"`, "Cache-Control": "no-store" } });
        }
        if (m === "GET" && !b) {
            const f = leadFilter(url), size = 50, page = Math.max(1, Number(url.searchParams.get("page")) || 1), sort = { old: "i.submitted_at ASC", name: "i.name COLLATE NOCASE", follow: "i.follow_up_on = '', i.follow_up_on" }[url.searchParams.get("sort")] || "i.submitted_at DESC";
            const [list, total, sources, team] = await DB.batch([DB.prepare(`SELECT ${LEAD_FIELDS} FROM inquiries i LEFT JOIN admins a ON a.id = i.assigned_to ${f.sql} ORDER BY ${sort}, i.id DESC LIMIT ? OFFSET ?`).bind(...f.values, size, (page - 1) * size), DB.prepare(`SELECT COUNT(*) n FROM inquiries i ${f.sql}`).bind(...f.values), DB.prepare("SELECT DISTINCT CASE WHEN utm_source <> '' THEN utm_source ELSE source_form END k FROM inquiries ORDER BY 1"), DB.prepare("SELECT id, COALESCE(NULLIF(name, ''), email) name FROM admins WHERE active = 1 AND role IN ('owner', 'sales') ORDER BY 2")]);
            return json({ leads: list.results, total: total.results[0].n, page, pages: Math.max(1, Math.ceil(total.results[0].n / size)), sources: sources.results.map(r => r.k), team: team.results });
        }
        const id = Number(b), row = id && await DB.prepare(`SELECT ${LEAD_FIELDS} FROM inquiries i LEFT JOIN admins a ON a.id = i.assigned_to WHERE i.id = ?`).bind(id).first();
        if (!row) return json({ error: "Enquiry not found." }, 404);
        if (m === "GET") {
            const digits = row.phone.replace(/\D/g, "").slice(-10), [events, same, team] = await DB.batch([DB.prepare("SELECT kind, body, author, created_at FROM inquiry_events WHERE inquiry_id = ? ORDER BY id DESC").bind(id), DB.prepare("SELECT id, name, project_name, lead_stage, submitted_at FROM inquiries WHERE id <> ? AND length(?) >= 7 AND substr(phone_digits, -10) = ? ORDER BY submitted_at DESC LIMIT 20").bind(id, digits, digits), DB.prepare("SELECT id, COALESCE(NULLIF(name, ''), email) name FROM admins WHERE active = 1 AND role IN ('owner', 'sales') ORDER BY 2")]);
            return json({ lead: row, events: events.results, same: same.results, team: team.results });
        }
        if (m === "PATCH") {
            const v = await body(), run = [];
            if (v.stage !== undefined && v.stage !== row.lead_stage) { if (!STAGES[v.stage] || v.stage === "closed_old") fail("Choose a stage."); run.push(DB.prepare("UPDATE inquiries SET lead_stage = ?, status = ?, updated_at = ? WHERE id = ?").bind(v.stage, statusForStage(v.stage), now(), id), event(env, user, id, "stage", `Moved from ${STAGES[row.lead_stage] || row.lead_stage} to ${STAGES[v.stage]}`)); }
            if (v.assignedTo !== undefined && (v.assignedTo || null) !== row.assigned_to) { const who = v.assignedTo ? await DB.prepare("SELECT id, COALESCE(NULLIF(name, ''), email) name FROM admins WHERE id = ? AND active = 1 AND role IN ('owner', 'sales')").bind(Number(v.assignedTo)).first() : null; if (v.assignedTo && !who) fail("Choose someone from the sales team."); run.push(DB.prepare("UPDATE inquiries SET assigned_to = ?, updated_at = ? WHERE id = ?").bind(who?.id ?? null, now(), id), event(env, user, id, "assign", who ? `Assigned to ${who.name}` : "Assignment removed")); }
            if (v.followUp !== undefined && v.followUp !== row.follow_up_on) { if (v.followUp && !isDay(v.followUp)) fail("Choose a follow-up date."); run.push(DB.prepare("UPDATE inquiries SET follow_up_on = ?, updated_at = ? WHERE id = ?").bind(v.followUp || "", now(), id), event(env, user, id, "follow", v.followUp ? `Follow-up set for ${v.followUp}` : v.done ? `Follow-up of ${row.follow_up_on} done` : "Follow-up removed")); }
            if (v.note) run.push(event(env, user, id, "note", text(v.note, "Note", 4000, { required: true })));
            if (run.length) { await DB.batch(run); await log(env, user, "Updated enquiry", `No. ${id}`); }
            return json({ ok: true, changed: run.length > 0 });
        }
    }
    if (a === "careers") {
        if (!can(OWNER)) return no();
        if (m === "GET") return json({ applications: await rows(DB.prepare("SELECT * FROM career_applications ORDER BY submitted_at DESC LIMIT 500")) });
        if (m === "PATCH" && b) { const v = await body(); if (!["new", "contacted", "closed"].includes(v.status)) fail("Choose a status."); const r = await DB.prepare("UPDATE career_applications SET status = ?, notes = ? WHERE id = ?").bind(v.status, text(v.notes || "", "Notes", 4000), Number(b)).run(); return r.meta.changes ? json({ ok: true }) : json({ error: "Application not found." }, 404); }
    }
    if (a === "settings") {
        if (!can(OWNER)) return no();
        if (m === "GET") return json({ settings: Object.fromEntries((await rows(DB.prepare("SELECT key, value FROM cms_settings"))).map(r => [r.key, r.value])), services: { email: Boolean(env.RESEND_API_KEY && env.ALERT_EMAIL_FROM && env.ALERT_EMAIL_TO), turnstile: Boolean(env.TURNSTILE_SECRET && env.TURNSTILE_SITE_KEY), r2: Boolean(env.MEDIA) } });
        if (m === "PUT") {
            const v = await body(), run = [];
            for (const [key, max] of Object.entries(SETTING_RULES)) if (Object.hasOwn(v, key)) {
                const value = text(String(v[key] ?? ""), key, max);
                if (key === "email" && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) fail("Check the email address.");
                if (["phone", "whatsapp"].includes(key) && !/^\+?[\d\s()-]{8,20}$/.test(value)) fail("Phone numbers need the country code, such as +91.");
                if (["instagram", "facebook", "youtube", "linkedin"].includes(key) && value && !/^https:\/\//.test(value)) fail("Social links must start with https://");
                if (key === "heroSeconds" && !(Number(value) >= 2 && Number(value) <= 30)) fail("Slides can stay for 2 to 30 seconds.");
                if (key === "gtmId" && value && !/^GTM-[A-Z0-9]+(\s*,\s*GTM-[A-Z0-9]+)*$/.test(value)) fail("The Tag Manager ID looks like GTM-XXXXXXX.");
                if (key === "pixelId" && value && !/^\d{10,20}(\s*,\s*\d{10,20})*$/.test(value)) fail("The Meta Pixel ID is a long number.");
                if (key === "ga4Id" && value && !/^G-[A-Z0-9]+(\s*,\s*G-[A-Z0-9]+)*$/.test(value)) fail("The Analytics ID looks like G-XXXXXXXXXX.");
                run.push(DB.prepare("INSERT INTO cms_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(key, value, now()));
            }
            if (run.length) await DB.batch(run); await log(env, user, "Saved website settings"); return json({ ok: true });
        }
    }
    if (a === "users") {
        if (!can(OWNER)) return no();
        if (m === "GET") return json({ users: await rows(DB.prepare("SELECT id, email, name, role, active, must_change_password, last_login_at, created_at FROM admins ORDER BY role, email")) });
        const temporary = () => base64Url(crypto.getRandomValues(new Uint8Array(12)));
        if (m === "POST" && !b) {
            const v = await body(), email = text(v.email || "", "Email", 160, { required: true }).toLowerCase();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("Check the email address."); if (!ANY.includes(v.role)) fail("Choose a role.");
            if (await DB.prepare("SELECT 1 FROM admins WHERE email = ? COLLATE NOCASE").bind(email).first()) fail("Someone already uses that email address.");
            const password = temporary(), h = await hashPassword(password);
            await DB.prepare("INSERT INTO admins (email, password_salt, password_hash, created_at, role, name) VALUES (?, ?, ?, ?, ?, ?)").bind(email, h.salt, h.hash, now(), v.role, text(v.name || "", "Name", 80, { required: true })).run();
            await log(env, user, "Added user", `${v.name}, ${v.role}`); return json({ temporaryPassword: password }, 201);
        }
        const row = b && await DB.prepare("SELECT * FROM admins WHERE id = ?").bind(Number(b)).first();
        if (!row) return json({ error: "User not found." }, 404);
        if (m === "POST" && c === "reset") { if (row.id === user.id) fail("Use Change password for your own account."); const password = temporary(), h = await hashPassword(password); await DB.batch([DB.prepare("UPDATE admins SET password_salt = ?, password_hash = ?, must_change_password = 1 WHERE id = ?").bind(h.salt, h.hash, row.id), DB.prepare("DELETE FROM cms_sessions WHERE admin_id = ?").bind(row.id)]); await log(env, user, "Reset password for", row.name || row.email); return json({ temporaryPassword: password }); }
        if (m === "PATCH") {
            const v = await body(), role = v.role ?? row.role, active = v.active === undefined ? row.active : v.active ? 1 : 0; if (!ANY.includes(role)) fail("Choose a role.");
            if (row.role === "owner" && row.active && (role !== "owner" || !active) && (await DB.prepare("SELECT COUNT(*) n FROM admins WHERE role = 'owner' AND active = 1").first()).n < 2) fail("There must always be one active owner.");
            await DB.batch([DB.prepare("UPDATE admins SET role = ?, active = ?, name = ? WHERE id = ?").bind(role, active, text(v.name ?? row.name, "Name", 80), row.id), ...(active && role === row.role ? [] : [DB.prepare("DELETE FROM cms_sessions WHERE admin_id = ?").bind(row.id)])]);
            await log(env, user, "Changed user", `${row.name || row.email}: ${role}${active ? "" : ", switched off"}`); return json({ ok: true });
        }
    }
    if (a === "activity" && m === "GET") { if (!can(OWNER)) return no(); const page = Math.max(1, Number(url.searchParams.get("page")) || 1); return json({ activity: await rows(DB.prepare("SELECT author, action, subject, created_at FROM cms_activity ORDER BY id DESC LIMIT 100 OFFSET ?").bind((page - 1) * 100)), page }); }
    return null;
}

export async function handleAdmin(request, env) {
    if (!env?.DB) return json({ error: "The CMS database is unavailable." }, 503);
    const url = new URL(request.url);
    try {
        if (!["GET", "HEAD"].includes(request.method) && !sameOrigin(request)) return json({ error: "A same-origin request is required." }, 403);
        const user = await authenticate(request, env);
        if (!user) return json({ error: "Please sign in." }, 401);
        const segments = url.pathname.replace(/^\/api\/cms\/admin\/?/i, "").split("/").filter(Boolean).map(decodeURIComponent);
        return await route(request, env, user, segments, url) || json({ error: "CMS endpoint not found." }, 404);
    } catch (error) {
        if (error instanceof ValidationError) return json({ error: error.message, ...(error.problems ? { missing: error.problems } : {}) }, 400);
        if (error instanceof URIError) return json({ error: "That address is not valid." }, 400);
        if (schemaNotReady(error)) return json({ error: "The database is not up to date. Apply the migrations first." }, 503);
        console.error("CMS admin request failed:", error?.name, String(error?.message || "").slice(0, 120));
        return json({ error: "Something went wrong and nothing was saved. Please try again." }, 500);
    }
}
