import { scrypt } from "scrypt-js";

const SESSION_COOKIE = "raj_cms_session";
const SESSION_DURATION_SECONDS = 8 * 60 * 60;
const SESSION_DURATION_MS = SESSION_DURATION_SECONDS * 1000;
const JSON_BODY_LIMIT = 256 * 1024;
const UPLOAD_LIMIT = 5 * 1024 * 1024;
const IMAGE_TYPES = [
    { type: "image/png", extension: "png", signature: bytes =>
        bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value) },
    { type: "image/jpeg", extension: "jpg", signature: bytes =>
        bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff },
    { type: "image/gif", extension: "gif", signature: bytes =>
        ["GIF87a", "GIF89a"].includes(new TextDecoder().decode(bytes.subarray(0, 6))) },
    { type: "image/webp", extension: "webp", signature: bytes =>
        bytes.length >= 12 &&
        new TextDecoder().decode(bytes.subarray(0, 4)) === "RIFF" &&
        new TextDecoder().decode(bytes.subarray(8, 12)) === "WEBP" }
];
const PROJECT_CATEGORIES = new Set(["jaipur", "ajmer", "mumbai", "villasinmumbai"]);
const ALLOWED_BUDGETS = new Set([
    "₹20–40 Lakh",
    "₹40–60 Lakh",
    "₹60–80 Lakh",
    "₹80 Lakh and Above"
]);
const PUBLIC_SETTING_KEYS = [
    "officeAddress",
    "phone",
    "whatsapp",
    "email",
    "businessHours"
];

export class ValidationError extends Error {}

function json(data, status = 200, headers = {}) {
    return new Response(data === null ? null : JSON.stringify(data), {
        status,
        headers: {
            "Cache-Control": "no-store",
            "Content-Type": "application/json; charset=utf-8",
            "X-Content-Type-Options": "nosniff",
            ...headers
        }
    });
}

function text(value, label, maxLength, { required = false } = {}) {
    if (typeof value !== "string") throw new ValidationError(`${label} must be text.`);
    const result = value.trim();
    if (required && !result) throw new ValidationError(`${label} is required.`);
    if (result.length > maxLength) {
        throw new ValidationError(`${label} must be ${maxLength} characters or fewer.`);
    }
    return result;
}

function validImagePath(value, label, required = false) {
    const imagePath = text(value, label, 500, { required });
    if (!imagePath) return "";
    if (!/^\/(?:images|uploads)\/[A-Za-z0-9._/-]+$/.test(imagePath) ||
        imagePath.includes("..") || imagePath.includes("//")) {
        throw new ValidationError(`${label} must be a site image or CMS upload path.`);
    }
    const extension = imagePath.split(".").pop().toLowerCase();
    if (!["png", "jpg", "jpeg", "gif", "webp"].includes(extension)) {
        throw new ValidationError(`${label} must use PNG, JPEG, GIF, or WebP format.`);
    }
    return imagePath;
}

function validSlug(value, label, maxLength) {
    const slug = text(value, label, maxLength, { required: true }).toLowerCase();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
        throw new ValidationError(`${label} can contain lowercase letters, numbers, and hyphens.`);
    }
    return slug;
}

async function readJson(request) {
    const declaredLength = Number(request.headers.get("content-length") || 0);
    if (declaredLength > JSON_BODY_LIMIT) throw new ValidationError("Request body is too large.");
    const reader = request.body?.getReader();
    if (!reader) throw new ValidationError("Request body must be valid JSON.");
    const chunks = [];
    let length = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > JSON_BODY_LIMIT) {
            await reader.cancel();
            throw new ValidationError("Request body is too large.");
        }
        chunks.push(value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    const body = new TextDecoder().decode(bytes);
    let value;
    try {
        value = JSON.parse(body);
    } catch {
        throw new ValidationError("Request body must be valid JSON.");
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new ValidationError("Request body must be an object.");
    }
    return value;
}

function cookieValue(request, name) {
    for (const part of (request.headers.get("cookie") || "").split(";")) {
        const separator = part.indexOf("=");
        if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
        try {
            return decodeURIComponent(part.slice(separator + 1).trim());
        } catch {
            return "";
        }
    }
    return "";
}

function cookie(token, maxAge = SESSION_DURATION_SECONDS) {
    return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

function bytesToHex(bytes) {
    return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(value) {
    if (typeof value !== "string" || !/^(?:[0-9a-f]{2})+$/i.test(value)) return null;
    return Uint8Array.from(value.match(/.{2}/g), pair => Number.parseInt(pair, 16));
}

function base64Url(bytes) {
    let binary = "";
    for (const value of bytes) binary += String.fromCharCode(value);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function hashToken(token) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    return bytesToHex(new Uint8Array(digest));
}

async function verifyPassword(password, salt, expectedHash) {
    const expected = hexToBytes(expectedHash);
    if (!expected || expected.length !== 64 || typeof salt !== "string" || !salt) return false;
    const actual = await scrypt(
        new TextEncoder().encode(password),
        new TextEncoder().encode(salt),
        16384,
        8,
        1,
        64
    );
    let difference = 0;
    for (let index = 0; index < expected.length; index += 1) {
        difference |= expected[index] ^ actual[index];
    }
    return difference === 0;
}

function sameOrigin(request) {
    const origin = request.headers.get("origin");
    if (!origin) return false;
    try {
        return new URL(origin).origin === new URL(request.url).origin;
    } catch {
        return false;
    }
}

function schemaNotReady(error) {
    const message = error && typeof error === "object" && "message" in error
        ? error.message
        : "";
    return typeof message === "string" &&
        /\bno such (?:table|column)\b/i.test(message);
}

async function authenticate(request, env) {
    const token = cookieValue(request, SESSION_COOKIE);
    if (!token) return null;
    const session = await env.DB.prepare(`
        SELECT admins.id, admins.email
        FROM cms_sessions
        JOIN admins ON admins.id = cms_sessions.admin_id
        WHERE cms_sessions.token_hash = ? AND cms_sessions.expires_at > ?
    `).bind(await hashToken(token), new Date().toISOString()).first();
    return session || null;
}

function pageFromRow(row) {
    if (!row) return null;
    const page = { ...row };
    if (typeof page.content_json === "string") {
        page.content = JSON.parse(page.content_json);
        for (const [key, value] of Object.entries(page.content)) {
            if (key.toLowerCase().includes("image") && typeof value === "string") {
                page.content[key] = normalizeImagePath(value);
            }
        }
        delete page.content_json;
    }
    return page;
}

function normalizeImagePath(value) {
    return typeof value === "string"
        ? value.replace(/^\/{2,}(?=(?:images|uploads)\/)/, "/")
        : value;
}

function projectFromRow(row) {
    if (!row) return null;
    return {
        ...row,
        page_path: `/projects/${row.slug}`,
        card_image: normalizeImagePath(row.card_image),
        layout_image: normalizeImagePath(row.layout_image),
        map_image: normalizeImagePath(row.map_image),
        gallery: JSON.parse(row.gallery_json).map(normalizeImagePath),
        amenities: JSON.parse(row.amenities_json),
        featured: Boolean(row.featured)
    };
}

function blogFromRow(row) {
    if (!row) return row;
    const { tags_json, content_json, slug_locked, ...post } = row;
    const result = {
        ...post,
        tags: JSON.parse(tags_json || "[]"),
        content_document: content_json ? JSON.parse(content_json) : null,
        featured_image: normalizeImagePath(row.featured_image),
        social_image: normalizeImagePath(row.social_image || "")
    };
    if (slug_locked !== undefined) result.slug_locked = Boolean(slug_locked);
    return result;
}

function validateBlogContentDocument(value) {
    if (value === undefined || value === null) return null;
    if (!value || typeof value !== "object" || Array.isArray(value) ||
        value.type !== "doc" || !Array.isArray(value.children)) {
        throw new ValidationError("Rich article content must be a document.");
    }

    let nodeCount = 1;
    let textLength = 0;
    const countNode = () => {
        nodeCount += 1;
        if (nodeCount > 1000) {
            throw new ValidationError("Rich article content contains too many elements.");
        }
    };
    const inlineChildren = (children, label) => {
        if (!Array.isArray(children) || children.length > 1000) {
            throw new ValidationError(`${label} must contain a valid list of text elements.`);
        }
        return children.map(node => {
            countNode();
            if (!node || typeof node !== "object" || Array.isArray(node) ||
                node.type !== "text") {
                throw new ValidationError(`${label} contains an unsupported element.`);
            }
            const textValue = text(node.text, "Rich text", 30000);
            textLength += textValue.length;
            if (textLength > 30000) {
                throw new ValidationError("Rich article text must be 30000 characters or fewer.");
            }
            const marks = node.marks === undefined ? [] : node.marks;
            if (!Array.isArray(marks) || marks.length > 4 ||
                marks.some(mark => !["bold", "italic", "underline", "strike"].includes(mark)) ||
                new Set(marks).size !== marks.length) {
                throw new ValidationError("Rich text contains an unsupported formatting mark.");
            }
            const result = { type: "text", text: textValue, marks };
            if (node.href !== undefined) {
                const href = text(node.href, "Rich text link", 2000, { required: true });
                if (/[\u0000-\u0020\\]/.test(href)) {
                    throw new ValidationError("Rich text links must use a safe URL.");
                }
                if (href.startsWith("/")) {
                    if (href.startsWith("//")) {
                        throw new ValidationError("Rich text links must use a safe URL.");
                    }
                } else {
                    let parsed;
                    try {
                        parsed = new URL(href);
                    } catch {
                        throw new ValidationError("Rich text links must use a safe URL.");
                    }
                    if (!["http:", "https:", "mailto:"].includes(parsed.protocol) ||
                        parsed.username || parsed.password) {
                        throw new ValidationError("Rich text links must use a safe URL.");
                    }
                }
                result.href = href;
            }
            return result;
        });
    };
    const blocks = children => {
        if (!Array.isArray(children) || children.length > 1000) {
            throw new ValidationError("Rich article content must contain a valid list of blocks.");
        }
        return children.map(node => {
            countNode();
            if (!node || typeof node !== "object" || Array.isArray(node)) {
                throw new ValidationError("Rich article content contains an unsupported block.");
            }
            if (["paragraph", "blockquote"].includes(node.type)) {
                return { type: node.type, children: inlineChildren(node.children, node.type) };
            }
            if (node.type === "heading") {
                if (![2, 3].includes(node.level)) {
                    throw new ValidationError("Rich article headings must use level 2 or 3.");
                }
                return {
                    type: "heading",
                    level: node.level,
                    children: inlineChildren(node.children, "Heading")
                };
            }
            if (node.type === "list") {
                if (typeof node.ordered !== "boolean" || !Array.isArray(node.children) ||
                    node.children.length > 100) {
                    throw new ValidationError("Rich article lists must contain valid list items.");
                }
                return {
                    type: "list",
                    ordered: node.ordered,
                    children: node.children.map(item => {
                        countNode();
                        if (!item || typeof item !== "object" || Array.isArray(item) ||
                            item.type !== "listItem") {
                            throw new ValidationError("Rich article lists contain an invalid item.");
                        }
                        return {
                            type: "listItem",
                            children: inlineChildren(item.children, "List item")
                        };
                    })
                };
            }
            if (node.type === "image") {
                return {
                    type: "image",
                    src: validImagePath(node.src, "Inline image", true),
                    alt: text(node.alt || "", "Inline image description", 300)
                };
            }
            throw new ValidationError("Rich article content contains an unsupported block.");
        });
    };

    return { type: "doc", children: blocks(value.children) };
}

function validateBlogTags(value) {
    if (!Array.isArray(value) || value.length > 20) {
        throw new ValidationError("Blog tags must be a list of no more than 20 items.");
    }
    const tags = [];
    const seen = new Set();
    for (const item of value) {
        const tag = text(item, "Blog tag", 40, { required: true });
        const normalized = tag.toLowerCase();
        if (!seen.has(normalized)) {
            seen.add(normalized);
            tags.push(tag);
        }
    }
    return tags;
}

function validateCanonicalUrl(value) {
    const canonicalUrl = text(value || "", "Canonical URL", 500);
    if (!canonicalUrl) return "";
    let parsed;
    try {
        parsed = new URL(canonicalUrl);
    } catch {
        throw new ValidationError("Canonical URL must be a valid HTTPS URL.");
    }
    if (parsed.protocol !== "https:" || parsed.username || parsed.password ||
        parsed.hash || !parsed.pathname.startsWith("/blog/")) {
        throw new ValidationError("Canonical URL must be an HTTPS Blog URL.");
    }
    return parsed.href;
}

function validateBlogPost(body) {
    const slug = validSlug(body.slug, "Post URL", 100);
    const status = body.status || "draft";
    if (!["published", "draft"].includes(status)) {
        throw new ValidationError("Choose published or unpublished status.");
    }
    const publishedAt = text(body.publishedAt, "Publication date", 10, { required: true });
    const parsedDate = new Date(`${publishedAt}T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(publishedAt) ||
        Number.isNaN(parsedDate.getTime()) ||
        parsedDate.toISOString().slice(0, 10) !== publishedAt) {
        throw new ValidationError("Publication date must be a valid calendar date.");
    }
    const contentDocument = validateBlogContentDocument(body.contentDocument);
    return {
        slug,
        title: text(body.title, "Title", 180, { required: true }),
        excerpt: text(body.excerpt, "Excerpt", 600, { required: true }),
        content: body.content === undefined && contentDocument
            ? ""
            : text(body.content, "Article content", 30000, { required: !contentDocument }),
        contentDocument,
        category: text(body.category, "Category", 80, { required: true }),
        author: text(body.author || "Raj Real Estate", "Author", 120, { required: true }),
        tags: validateBlogTags(body.tags === undefined ? [] : body.tags),
        seoTitle: text(body.seoTitle || "", "SEO title", 200),
        seoDescription: text(body.seoDescription || "", "SEO description", 320),
        canonicalUrl: validateCanonicalUrl(body.canonicalUrl),
        socialTitle: text(body.socialTitle || "", "Social title", 200),
        socialDescription: text(body.socialDescription || "", "Social description", 320),
        socialImage: validImagePath(body.socialImage || "", "Social image"),
        featuredImage: validImagePath(body.featuredImage, "Featured image", true),
        publishedAt,
        status
    };
}

function validateProject(body) {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new ValidationError("Project details are required.");
    }
    const slug = validSlug(body.slug, "Project URL", 80);
    const status = body.status || "draft";
    if (!["published", "draft"].includes(status)) {
        throw new ValidationError("Choose published or unpublished status.");
    }
    const category = text(body.category || "jaipur", "Project category", 40, { required: true }).toLowerCase();
    if (!PROJECT_CATEGORIES.has(category)) {
        throw new ValidationError("Choose one of the available project listing categories.");
    }
    if (!Array.isArray(body.gallery) || body.gallery.length > 30) {
        throw new ValidationError("Gallery must contain no more than 30 image paths.");
    }
    if (!Array.isArray(body.amenities) || body.amenities.length > 50) {
        throw new ValidationError("Amenities must contain no more than 50 entries.");
    }
    const gallery = body.gallery.map((image, index) =>
        validImagePath(image, `Gallery image ${index + 1}`, true)
    );
    const amenities = body.amenities.map((item, index) => {
        if (!item || typeof item !== "object" || Array.isArray(item)) {
            throw new ValidationError(`Amenity ${index + 1} is invalid.`);
        }
        const label = text(item.label, `Amenity ${index + 1}`, 100, { required: true });
        const icon = text(item.icon || "bi-check-circle", `Amenity ${index + 1} icon`, 60);
        if (!/^bi-[a-z0-9-]+$/.test(icon)) {
            throw new ValidationError(`Amenity ${index + 1} icon is invalid.`);
        }
        return { label, icon };
    });
    const videoUrl = text(body.videoUrl || "", "Video URL", 500);
    if (videoUrl) {
        let parsed;
        try {
            parsed = new URL(videoUrl);
        } catch {
            throw new ValidationError("Video URL must be a valid YouTube link.");
        }
        if (parsed.protocol !== "https:" ||
            !["youtube.com", "www.youtube.com", "youtu.be", "www.youtube-nocookie.com"].includes(parsed.hostname)) {
            throw new ValidationError("Video URL must be a valid YouTube link.");
        }
    }
    const sortOrder = Number(body.sortOrder ?? 0);
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 10000) {
        throw new ValidationError("Display order must be a whole number between 0 and 10000.");
    }
    return {
        slug,
        name: text(body.name, "Project name", 120, { required: true }),
        category,
        locationLabel: text(body.locationLabel || "", "Location label", 120),
        bannerLabel: text(body.bannerLabel || "", "Banner location label", 160),
        location: text(body.location || "", "Project location", 240),
        summary: text(body.summary || "", "Card summary", 600),
        description: text(body.description || "", "Project description", 10000),
        pageTitle: text(body.pageTitle || "", "Page title", 200),
        seoDescription: text(body.seoDescription || "", "SEO description", 320),
        cardImage: validImagePath(body.cardImage || "", "Card image"),
        gallery,
        layoutImage: validImagePath(body.layoutImage || "", "Layout image"),
        mapImage: validImagePath(body.mapImage || "", "Map image"),
        amenities,
        videoUrl,
        featured: body.featured === true,
        sortOrder,
        status
    };
}

async function login(request, env) {
    if (!sameOrigin(request)) return json({ error: "A same-origin request is required." }, 403);
    const body = await readJson(request);
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (password.length > 256) return json({ error: "Email or password is incorrect." }, 401);
    const address = request.headers.get("cf-connecting-ip") || "unknown";
    const now = new Date();
    const attempt = await env.DB.prepare(`
        SELECT blocked_until FROM cms_login_attempts WHERE address = ?
    `).bind(address).first();
    if (attempt?.blocked_until && Date.parse(attempt.blocked_until) > now.getTime()) {
        return json({ error: "Too many sign-in attempts. Try again later." }, 429);
    }

    const admin = await env.DB.prepare(`
        SELECT id, email, password_salt, password_hash
        FROM admins WHERE email = ? COLLATE NOCASE
    `).bind(email).first();
    let valid = false;
    if (admin) {
        valid = await verifyPassword(password, admin.password_salt, admin.password_hash);
    } else {
        const configuredAdmin = await env.DB.prepare(
            "SELECT 1 FROM admins LIMIT 1"
        ).first();
        if (!configuredAdmin) {
            return json({
                error: "CMS administrator is not provisioned. Complete the approved administrator setup."
            }, 503);
        }
        await verifyPassword(password || "invalid-password", "cms-login-placeholder", "00".repeat(64));
    }
    if (!valid) {
        const current = await env.DB.prepare(`
            SELECT attempts, blocked_until FROM cms_login_attempts WHERE address = ?
        `).bind(address).first();
        const lockoutExpired = Boolean(current?.blocked_until) &&
            !(Date.parse(current.blocked_until) > now.getTime());
        const attempts = lockoutExpired ? 1 : Number(current?.attempts || 0) + 1;
        const blockedUntil = attempts >= 5
            ? new Date(now.getTime() + 15 * 60 * 1000).toISOString()
            : null;
        await env.DB.prepare(`
            INSERT INTO cms_login_attempts (address, attempts, blocked_until, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(address) DO UPDATE SET
                attempts = excluded.attempts,
                blocked_until = excluded.blocked_until,
                updated_at = excluded.updated_at
        `).bind(address, attempts, blockedUntil, now.toISOString()).run();
        return json({ error: "Email or password is incorrect." }, 401);
    }

    await env.DB.prepare("DELETE FROM cms_login_attempts WHERE address = ?").bind(address).run();
    await env.DB.prepare("DELETE FROM cms_sessions WHERE expires_at <= ?").bind(now.toISOString()).run();
    const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
    const token = base64Url(tokenBytes);
    await env.DB.prepare(`
        INSERT INTO cms_sessions (token_hash, admin_id, expires_at, created_at)
        VALUES (?, ?, ?, ?)
    `).bind(
        await hashToken(token),
        admin.id,
        new Date(now.getTime() + SESSION_DURATION_MS).toISOString(),
        now.toISOString()
    ).run();
    return json(
        { admin: { email: admin.email } },
        200,
        { "Set-Cookie": cookie(token) }
    );
}

async function loginSession(request, env) {
    const session = await authenticate(request, env);
    if (!session) {
        const token = cookieValue(request, SESSION_COOKIE);
        return json(
            { error: "Authentication required." },
            401,
            token ? { "Set-Cookie": cookie("", 0) } : {}
        );
    }
    return json({ admin: session });
}

async function logout(request, env) {
    if (!sameOrigin(request)) return json({ error: "A same-origin request is required." }, 403);
    const token = cookieValue(request, SESSION_COOKIE);
    if (token) {
        await env.DB.prepare("DELETE FROM cms_sessions WHERE token_hash = ?")
            .bind(await hashToken(token)).run();
    }
    return new Response(null, {
        status: 204,
        headers: {
            "Cache-Control": "no-store",
            "Set-Cookie": cookie("", 0),
            "X-Content-Type-Options": "nosniff"
        }
    });
}

async function summary(env) {
    const counts = async table => {
        const { results = [] } = await env.DB.prepare(
            `SELECT status, COUNT(*) AS count FROM ${table} GROUP BY status`
        ).all();
        return Object.fromEntries(results.map(row => [row.status, Number(row.count)]));
    };
    const [projects, pages, blog, inquiries, careers] = await Promise.all([
        counts("cms_projects"),
        counts("cms_pages"),
        counts("cms_blog_posts"),
        counts("inquiries"),
        counts("career_applications")
    ]);
    return json({ projects, pages, blog, inquiries, careers });
}

async function listInquiries(url, env) {
    const pageInput = Number.parseInt(url.searchParams.get("page") || "1", 10) || 1;
    const status = url.searchParams.get("status") || "all";
    const search = (url.searchParams.get("search") || "").trim().slice(0, 120);
    if (!["all", "new", "contacted", "closed"].includes(status)) {
        return json({ error: "Choose a valid enquiry status filter." }, 400);
    }
    const conditions = [];
    const values = [];
    if (status !== "all") {
        conditions.push("status = ?");
        values.push(status);
    }
    if (search) {
        conditions.push("(name LIKE ? OR phone LIKE ? OR email LIKE ? OR project_name LIKE ?)");
        values.push(...Array(4).fill(`%${search}%`));
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const totalRow = await env.DB.prepare(
        `SELECT COUNT(*) AS count FROM inquiries ${where}`
    ).bind(...values).first();
    const total = Number(totalRow.count);
    const pages = Math.max(1, Math.ceil(total / 50));
    const page = Math.min(Math.max(1, pageInput), pages);
    const { results: inquiries = [] } = await env.DB.prepare(`
        SELECT id, name, phone, email, message, budget, project_name, source_form, source_page,
               status, submitted_at
        FROM inquiries ${where}
        ORDER BY submitted_at DESC, id DESC
        LIMIT ? OFFSET ?
    `).bind(...values, 50, (page - 1) * 50).all();
    return json({ inquiries, total, page, pages });
}

async function listCareerApplications(url, env) {
    const pageInput = Number.parseInt(url.searchParams.get("page") || "1", 10) || 1;
    const status = url.searchParams.get("status") || "all";
    const search = (url.searchParams.get("search") || "").trim().slice(0, 120);
    if (!["all", "new", "contacted", "closed"].includes(status)) {
        return json({ error: "Choose a valid career application status filter." }, 400);
    }
    const conditions = [];
    const values = [];
    if (status !== "all") {
        conditions.push("status = ?");
        values.push(status);
    }
    if (search) {
        conditions.push("(name LIKE ? OR phone LIKE ? OR email LIKE ? OR applied_position LIKE ?)");
        values.push(...Array(4).fill(`%${search}%`));
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const total = Number((await env.DB.prepare(`
        SELECT COUNT(*) AS count FROM career_applications ${where}
    `).bind(...values).first()).count);
    const pages = Math.max(1, Math.ceil(total / 50));
    const page = Math.min(Math.max(1, pageInput), pages);
    const { results: applications = [] } = await env.DB.prepare(`
        SELECT id, name, phone, email, address, qualification, experience, applied_position,
               resume_url, cover_letter, status, submitted_at
        FROM career_applications ${where}
        ORDER BY submitted_at DESC, id DESC
        LIMIT ? OFFSET ?
    `).bind(...values, 50, (page - 1) * 50).all();
    return json({ applications, total, page, pages });
}

async function listProjects(url, env) {
    const pageInput = Number.parseInt(url.searchParams.get("page") || "1", 10) || 1;
    const pageSize = 10;
    const search = (url.searchParams.get("search") || "").trim().slice(0, 120);
    const requestedStatus = url.searchParams.get("status") || "all";
    const status = ["all", "published", "draft", "deleted"].includes(requestedStatus)
        ? requestedStatus
        : "all";
    const conditions = [];
    const values = [];
    if (status !== "all") {
        conditions.push("status = ?");
        values.push(status);
    } else {
        conditions.push("status != 'deleted'");
    }
    if (search) {
        conditions.push("(name LIKE ? OR location LIKE ? OR slug LIKE ?)");
        values.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    const where = `WHERE ${conditions.join(" AND ")}`;
    const total = Number((await env.DB.prepare(`
        SELECT COUNT(*) AS count FROM cms_projects ${where}
    `).bind(...values).first()).count);
    const pages = Math.ceil(total / pageSize);
    const page = Math.max(1, Math.min(pageInput, Math.max(1, pages)));
    const { results = [] } = await env.DB.prepare(`
        SELECT slug, name, category, location_label, banner_label, location, summary, description,
               page_title, seo_description, card_image, gallery_json, layout_image, map_image,
               amenities_json, video_url, page_path, featured, sort_order, status, updated_at
        FROM cms_projects ${where}
        ORDER BY sort_order ASC, name COLLATE NOCASE ASC LIMIT ? OFFSET ?
    `).bind(...values, pageSize, (page - 1) * pageSize).all();
    return json({
        projects: results.map(projectFromRow),
        page,
        pageSize,
        total,
        pages
    });
}

async function putPage(slug, body, env) {
    const seoTitle = text(body.seoTitle, "SEO title", 200, { required: true });
    const seoDescription = text(body.seoDescription || "", "SEO description", 320);
    if (!["published", "draft"].includes(body.status)) {
        throw new ValidationError("Choose published or unpublished status.");
    }
    const existing = await env.DB.prepare(`
        SELECT content_json FROM cms_pages WHERE slug = ?
    `).bind(slug).first();
    if (!existing) return json({ error: "Page not found." }, 404);
    const content = JSON.parse(existing.content_json);
    if (body.content !== undefined) {
        if (!body.content || typeof body.content !== "object" || Array.isArray(body.content)) {
            throw new ValidationError("Page content must be a set of text fields.");
        }
        const keys = Object.keys(body.content);
        if (keys.length > 80) throw new ValidationError("Too many editable page fields.");
        for (const key of keys) {
            if (!Object.hasOwn(content, key)) {
                throw new ValidationError("An unknown page content field was submitted.");
            }
            const value = text(body.content[key], "Page content", 10000);
            content[key] = key.toLowerCase().includes("image")
                ? validImagePath(value, "Page image")
                : value;
        }
        if (new TextEncoder().encode(JSON.stringify(content)).length > 64000) {
            throw new ValidationError("Page content is too large to save.");
        }
    }
    await env.DB.prepare(`
        UPDATE cms_pages
        SET seo_title = ?, seo_description = ?, content_json = ?, status = ?, updated_at = ?
        WHERE slug = ?
    `).bind(
        seoTitle,
        seoDescription,
        JSON.stringify(content),
        body.status,
        new Date().toISOString(),
        slug
    ).run();
    const page = await env.DB.prepare(`
        SELECT slug, path, label, title, seo_title, seo_description, content_json, status, updated_at
        FROM cms_pages WHERE slug = ?
    `).bind(slug).first();
    return json({ page: pageFromRow(page) });
}

function githubConfiguration(env) {
    const owner = env.GITHUB_OWNER;
    const repo = env.GITHUB_REPO;
    const branch = env.GITHUB_BRANCH;
    const isPreview = env.GITHUB_ENVIRONMENT === "preview";
    const isProduction = env.GITHUB_ENVIRONMENT === "production";
    const directory = env.GITHUB_UPLOAD_DIR || "uploads";
    if (!env.GITHUB_TOKEN || !owner || !repo || !branch ||
        (!isPreview && !isProduction) ||
        (isPreview && branch.toLowerCase() === "main") ||
        (isProduction && branch.toLowerCase() !== "main") ||
        !/^[A-Za-z0-9_.-]+$/.test(owner) ||
        !/^[A-Za-z0-9_.-]+$/.test(repo) ||
        !/^[A-Za-z0-9_./-]+$/.test(branch) ||
        directory !== "uploads") {
        return null;
    }
    return { owner, repo, branch, directory, token: env.GITHUB_TOKEN };
}

function uploadPath(value) {
    if (typeof value !== "string" || !/^\/uploads\/[A-Za-z0-9._-]+\.(?:png|jpe?g|gif|webp)$/i.test(value) ||
        value.includes("..")) {
        throw new ValidationError("The upload path must point to an image in /uploads/.");
    }
    return value.slice(1);
}

function githubUrl(config, filePath) {
    const encodedPath = filePath.split("/").map(encodeURIComponent).join("/");
    return `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encodedPath}`;
}

async function githubRequest(config, filePath, method, body = undefined) {
    const url = new URL(githubUrl(config, filePath));
    if (method === "GET") url.searchParams.set("ref", config.branch);
    return fetch(url, {
        method,
        headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${config.token}`,
            "X-GitHub-Api-Version": "2022-11-28",
            ...(body ? { "Content-Type": "application/json" } : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(20000)
    });
}

function githubFailure(status, headers) {
    if (status === 429 ||
        (status === 403 && headers?.get("x-ratelimit-remaining") === "0")) {
        return json({ error: "GitHub API rate limit reached. Try again later." }, 503);
    }
    if (status === 401 || status === 403) {
        return json({ error: "GitHub rejected the upload credentials or repository permissions." }, 502);
    }
    if (status === 404) return json({ error: "The GitHub image or configured repository was not found." }, 404);
    if (status === 409 || status === 422) {
        return json({ error: "GitHub could not update that image. Refresh the image and try again." }, 409);
    }
    return json({ error: "GitHub image storage is temporarily unavailable." }, 502);
}

function base64(bytes) {
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return btoa(binary);
}

async function uploadImage(request, env) {
    const config = githubConfiguration(env);
    if (!config) return json({ error: "GitHub image storage is not configured." }, 503);
    let form;
    try {
        form = await request.formData();
    } catch {
        return json({ error: "Choose an image to upload." }, 400);
    }
    const file = form.get("image");
    if (!file || typeof file.arrayBuffer !== "function" || file.size < 1) {
        return json({ error: "Choose an image to upload." }, 400);
    }
    if (file.size > UPLOAD_LIMIT) {
        return json({ error: "The image must be 5 MB or smaller." }, 413);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const imageType = IMAGE_TYPES.find(candidate => candidate.signature(bytes));
    if (!imageType) {
        return json({ error: "Upload a valid PNG, JPEG, GIF, or WebP image." }, 400);
    }
    const fileExtension = typeof file.name === "string"
        ? file.name.split(".").pop()?.toLowerCase()
        : "";
    const acceptedExtensions = imageType.extension === "jpg"
        ? ["jpg", "jpeg"]
        : [imageType.extension];
    if (!acceptedExtensions.includes(fileExtension)) {
        return json({
            error: "The image filename extension must match its PNG, JPEG, GIF, or WebP content."
        }, 400);
    }

    const requestedPath = form.get("replacePath");
    let filename;
    let sha;
    if (requestedPath) {
        try {
            filename = uploadPath(requestedPath);
        } catch (error) {
            return json({ error: error.message }, 400);
        }
        if (filename.split(".").pop().toLowerCase() !== imageType.extension &&
            !(imageType.extension === "jpg" && filename.toLowerCase().endsWith(".jpeg"))) {
            return json({ error: "Replacement image type must match the existing file extension." }, 400);
        }
        let existing;
        try {
            existing = await githubRequest(config, filename, "GET");
        } catch (error) {
            console.error("GitHub image lookup failed:", error.name);
            return json({ error: "GitHub image storage is temporarily unavailable." }, 502);
        }
        if (existing.status === 404) {
            return json({ error: "The image to replace was not found." }, 404);
        }
        if (!existing.ok) return githubFailure(existing.status, existing.headers);
        let content;
        try {
            content = await existing.json();
        } catch (error) {
            console.error("GitHub image metadata could not be read:", error.name);
            return json({ error: "GitHub image storage returned invalid metadata." }, 502);
        }
        if (typeof content?.sha !== "string" || !content.sha) {
            return json({ error: "GitHub image storage returned invalid metadata." }, 502);
        }
        sha = content.sha;
    } else {
        const random = base64Url(crypto.getRandomValues(new Uint8Array(18)));
        filename = `${config.directory}/${random}.${imageType.extension}`;
    }

    const payload = {
        message: `${requestedPath ? "Update" : "Upload"} CMS image ${filename.slice(config.directory.length + 1)}`,
        content: base64(bytes),
        branch: config.branch,
        ...(sha ? { sha } : {})
    };
    let response;
    try {
        response = await githubRequest(config, filename, "PUT", payload);
    } catch (error) {
        console.error("GitHub image write failed:", error.name);
        return json({ error: "GitHub image storage is temporarily unavailable." }, 502);
    }
    if (!response.ok) return githubFailure(response.status, response.headers);
    return json({
        image: {
            url: `/${filename}`,
            contentType: imageType.type,
            size: bytes.length
        }
    }, 201);
}

function blogContentReferencesImage(contentJson, imagePath) {
    if (!contentJson) return false;
    const visit = value => {
        if (Array.isArray(value)) return value.some(visit);
        if (!value || typeof value !== "object") return false;
        if (value.type === "image" && value.src === imagePath) return true;
        return Object.values(value).some(visit);
    };
    return visit(JSON.parse(contentJson));
}

async function deleteImage(path, env) {
    let filePath;
    try {
        filePath = uploadPath(path);
    } catch (error) {
        return json({ error: error.message }, 400);
    }
    const referenced = await Promise.all([
        env.DB.prepare(`
            SELECT card_image, gallery_json, layout_image, map_image
            FROM cms_projects
        `).all(),
        env.DB.prepare("SELECT featured_image, social_image, content_json FROM cms_blog_posts").all(),
        env.DB.prepare("SELECT content_json FROM cms_pages").all()
    ]);
    const needle = `/${filePath}`;
    const projectRows = referenced[0].results || [];
    const blogRows = referenced[1].results || [];
    const pageRows = referenced[2].results || [];
    const isUsed = projectRows.some(row =>
        row.card_image === needle || row.layout_image === needle || row.map_image === needle ||
        String(row.gallery_json).includes(needle)
    ) || blogRows.some(row =>
        row.featured_image === needle ||
        row.social_image === needle ||
        blogContentReferencesImage(row.content_json, needle)
    ) ||
        pageRows.some(row => String(row.content_json).includes(needle));
    if (isUsed) {
        return json({ error: "This image is still referenced by CMS content. Remove its references before deleting it." }, 409);
    }
    const config = githubConfiguration(env);
    if (!config) return json({ error: "GitHub image storage is not configured." }, 503);
    let existing;
    try {
        existing = await githubRequest(config, filePath, "GET");
    } catch (error) {
        console.error("GitHub image lookup failed:", error.name);
        return json({ error: "GitHub image storage is temporarily unavailable." }, 502);
    }
    if (existing.status === 404) return json({ error: "Image not found." }, 404);
    if (!existing.ok) return githubFailure(existing.status, existing.headers);
    let content;
    try {
        content = await existing.json();
    } catch (error) {
        console.error("GitHub image metadata could not be read:", error.name);
        return json({ error: "GitHub image storage returned invalid metadata." }, 502);
    }
    if (typeof content?.sha !== "string" || !content.sha) {
        return json({ error: "GitHub image storage returned invalid metadata." }, 502);
    }
    let response;
    try {
        response = await githubRequest(config, filePath, "DELETE", {
            message: `Delete unused CMS image ${filePath.slice(config.directory.length + 1)}`,
            sha: content.sha,
            branch: config.branch
        });
    } catch (error) {
        console.error("GitHub image deletion failed:", error.name);
        return json({ error: "GitHub image storage is temporarily unavailable." }, 502);
    }
    if (!response.ok) return githubFailure(response.status, response.headers);
    return json(null, 204);
}

async function handlePublicApi(request, url, env, segments) {
    const method = request.method;
    if (segments[0] === "public" && method === "GET") {
        if (segments[1] === "projects" && segments.length === 2) {
            const { results = [] } = await env.DB.prepare(`
                SELECT slug, name, category, location_label, banner_label, location, summary, description,
                       page_title, seo_description, card_image, gallery_json, layout_image, map_image,
                       amenities_json, video_url, page_path, featured, sort_order, status, updated_at
                FROM cms_projects WHERE status = 'published'
                ORDER BY sort_order ASC, name COLLATE NOCASE ASC
            `).all();
            return json({ projects: results.map(projectFromRow) });
        }
        if (segments[1] === "projects" && segments.length === 3) {
            const row = await env.DB.prepare(`
                SELECT slug, name, category, location_label, banner_label, location, summary, description,
                       page_title, seo_description, card_image, gallery_json, layout_image, map_image,
                       amenities_json, video_url, page_path, featured, sort_order, status, updated_at
                FROM cms_projects WHERE slug = ? AND status = 'published'
            `).bind(segments[2]).first();
            return row
                ? json({ project: projectFromRow(row) })
                : json({ error: "Project not found." }, 404);
        }
        if (segments[1] === "pages" && segments.length === 2) {
            const { results = [] } = await env.DB.prepare(`
                SELECT slug, path, label, title, seo_title, seo_description
                FROM cms_pages WHERE status = 'published'
            `).all();
            return json({ pages: results });
        }
        if (segments[1] === "pages" && segments.length === 3) {
            const row = await env.DB.prepare(`
                SELECT slug, path, label, title, seo_title, seo_description, content_json
                FROM cms_pages WHERE slug = ? AND status = 'published'
            `).bind(segments[2]).first();
            return row
                ? json({ page: pageFromRow(row) })
                : json({ error: "Page not found." }, 404);
        }
        if (segments[1] === "settings" && segments.length === 2) {
            const placeholders = PUBLIC_SETTING_KEYS.map(() => "?").join(", ");
            const { results = [] } = await env.DB.prepare(
                `SELECT key, value FROM cms_settings WHERE key IN (${placeholders})`
            ).bind(...PUBLIC_SETTING_KEYS).all();
            return json({ settings: Object.fromEntries(results.map(row => [row.key, row.value])) });
        }
        if (segments[1] === "blog" && segments.length === 2) {
            const { results = [] } = await env.DB.prepare(`
                SELECT slug, title, excerpt, content, category, featured_image, published_at,
                       author, tags_json, seo_title, seo_description, canonical_url,
                       social_title, social_description, social_image, content_json
                FROM cms_blog_posts WHERE status = 'published'
                ORDER BY published_at DESC, title COLLATE NOCASE ASC
            `).all();
            return json({ posts: results.map(blogFromRow) });
        }
        if (segments[1] === "blog" && segments.length === 3) {
            const post = await env.DB.prepare(`
                SELECT slug, title, excerpt, content, category, featured_image, published_at,
                       author, tags_json, seo_title, seo_description, canonical_url,
                       social_title, social_description, social_image, content_json
                FROM cms_blog_posts WHERE slug = ? AND status = 'published'
            `).bind(segments[2]).first();
            return post
                ? json({ post: blogFromRow(post) })
                : json({ error: "Blog post not found." }, 404);
        }
    }
    return null;
}

async function handleAdminApi(request, url, env, segments) {
    const method = request.method;
    if (segments.length === 2 && segments[1] === "summary" && method === "GET") {
        return summary(env);
    }
    if (segments.length === 2 && segments[1] === "inquiries" && method === "GET") {
        return listInquiries(url, env);
    }
    if (segments.length === 2 && segments[1] === "careers" && method === "GET") {
        return listCareerApplications(url, env);
    }
    if (segments.length === 4 && segments[1] === "careers" &&
        segments[3] === "status" && method === "PATCH") {
        const id = /^\d+$/.test(segments[2]) ? Number(segments[2]) : NaN;
        const body = await readJson(request);
        if (!Number.isSafeInteger(id) || id < 1 ||
            !["new", "contacted", "closed"].includes(body.status)) {
            return json({ error: "Choose a valid career application status." }, 400);
        }
        const result = await env.DB.prepare(
            "UPDATE career_applications SET status = ? WHERE id = ?"
        ).bind(body.status, id).run();
        return result.meta.changes
            ? json({ success: true })
            : json({ error: "Career application not found." }, 404);
    }
    if (segments.length === 4 && segments[1] === "inquiries" &&
        segments[3] === "status" && method === "PATCH") {
        const id = /^\d+$/.test(segments[2]) ? Number(segments[2]) : NaN;
        const body = await readJson(request);
        if (!Number.isSafeInteger(id) || id < 1 ||
            !["new", "contacted", "closed"].includes(body.status)) {
            return json({ error: "Choose a valid enquiry status." }, 400);
        }
        const result = await env.DB.prepare(
            "UPDATE inquiries SET status = ? WHERE id = ?"
        ).bind(body.status, id).run();
        return result.meta.changes
            ? json({ success: true })
            : json({ error: "Enquiry not found." }, 404);
    }
    if (segments.length === 2 && segments[1] === "blog" && method === "GET") {
        const { results = [] } = await env.DB.prepare(`
            SELECT cms_blog_posts.*,
                EXISTS (
                    SELECT 1 FROM cms_blog_slug_locks
                    WHERE cms_blog_slug_locks.slug = cms_blog_posts.slug
                ) AS slug_locked
            FROM cms_blog_posts
            ORDER BY updated_at DESC, title COLLATE NOCASE ASC
        `).all();
        return json({ posts: results.map(blogFromRow) });
    }
    if (segments.length === 2 && segments[1] === "blog" && method === "POST") {
        const post = validateBlogPost(await readJson(request));
        if (await env.DB.prepare("SELECT 1 FROM cms_blog_slug_locks WHERE slug = ?")
            .bind(post.slug).first()) {
            return json({ error: "That Blog URL was previously published and is permanently reserved." }, 409);
        }
        if (await env.DB.prepare("SELECT 1 FROM cms_blog_posts WHERE slug = ?")
            .bind(post.slug).first()) {
            return json({ error: "That post URL is already in use." }, 409);
        }
        const now = new Date().toISOString();
        await env.DB.prepare(`
            INSERT INTO cms_blog_posts
                (slug, title, excerpt, content, category, featured_image, published_at,
                 status, created_at, updated_at, author, tags_json, seo_title,
                 seo_description, canonical_url, social_title, social_description,
                 social_image, content_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
            post.slug, post.title, post.excerpt, post.content, post.category,
            post.featuredImage, post.publishedAt, post.status, now, now, post.author,
            JSON.stringify(post.tags), post.seoTitle, post.seoDescription,
            post.canonicalUrl, post.socialTitle, post.socialDescription,
            post.socialImage, post.contentDocument ? JSON.stringify(post.contentDocument) : ""
        ).run();
        return json({
            post: blogFromRow(await env.DB.prepare("SELECT * FROM cms_blog_posts WHERE slug = ?")
                .bind(post.slug).first())
        }, 201);
    }
    if (segments.length === 3 && segments[1] === "blog" && method === "PUT") {
        const post = validateBlogPost(await readJson(request));
        const current = await env.DB.prepare("SELECT slug FROM cms_blog_posts WHERE slug = ?")
            .bind(segments[2]).first();
        if (!current) {
            return json({ error: "Blog post not found." }, 404);
        }
        if (post.slug !== current.slug &&
            (await env.DB.prepare("SELECT 1 FROM cms_blog_slug_locks WHERE slug = ?")
                .bind(current.slug).first() ||
             await env.DB.prepare("SELECT 1 FROM cms_blog_slug_locks WHERE slug = ?")
                .bind(post.slug).first())) {
            return json({ error: "A previously published Blog URL cannot be changed or reused." }, 409);
        }
        if (post.slug !== segments[2] &&
            await env.DB.prepare("SELECT 1 FROM cms_blog_posts WHERE slug = ?")
                .bind(post.slug).first()) {
            return json({ error: "That post URL is already in use." }, 409);
        }
        await env.DB.prepare(`
            UPDATE cms_blog_posts SET
                slug = ?, title = ?, excerpt = ?, content = ?, category = ?,
                featured_image = ?, published_at = ?, status = ?, updated_at = ?,
                author = ?, tags_json = ?, seo_title = ?, seo_description = ?,
                canonical_url = ?, social_title = ?, social_description = ?,
                social_image = ?, content_json = ?
            WHERE slug = ?
        `).bind(
            post.slug, post.title, post.excerpt, post.content, post.category,
            post.featuredImage, post.publishedAt, post.status,
            new Date().toISOString(), post.author, JSON.stringify(post.tags),
            post.seoTitle, post.seoDescription, post.canonicalUrl,
            post.socialTitle, post.socialDescription, post.socialImage,
            post.contentDocument ? JSON.stringify(post.contentDocument) : "",
            segments[2]
        ).run();
        return json({
            post: blogFromRow(await env.DB.prepare("SELECT * FROM cms_blog_posts WHERE slug = ?")
                .bind(post.slug).first())
        });
    }
    if (segments.length === 3 && segments[1] === "blog" && method === "DELETE") {
        const result = await env.DB.prepare("DELETE FROM cms_blog_posts WHERE slug = ?")
            .bind(segments[2]).run();
        return result.meta.changes
            ? new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } })
            : json({ error: "Blog post not found." }, 404);
    }
    if (segments.length === 2 && segments[1] === "projects" && method === "GET") {
        return listProjects(url, env);
    }
    if (segments.length === 2 && segments[1] === "projects" && method === "POST") {
        const project = validateProject(await readJson(request));
        if (await env.DB.prepare("SELECT 1 FROM cms_projects WHERE slug = ?")
            .bind(project.slug).first()) {
            return json({ error: "That project URL is already in use." }, 409);
        }
        const now = new Date().toISOString();
        await env.DB.prepare(`
            INSERT INTO cms_projects (
                slug, name, category, location_label, banner_label, location, summary, description,
                page_title, seo_description, card_image, gallery_json, layout_image, map_image,
                amenities_json, video_url, page_path, featured, sort_order, status, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
            project.slug, project.name, project.category, project.locationLabel,
            project.bannerLabel, project.location, project.summary, project.description,
            project.pageTitle, project.seoDescription, project.cardImage,
            JSON.stringify(project.gallery), project.layoutImage, project.mapImage,
            JSON.stringify(project.amenities), project.videoUrl,
            `/projects/${project.slug}.html`, Number(project.featured),
            project.sortOrder, project.status, now
        ).run();
        const row = await env.DB.prepare(`
            SELECT slug, name, category, location_label, banner_label, location, summary, description,
                   page_title, seo_description, card_image, gallery_json, layout_image, map_image,
                   amenities_json, video_url, page_path, featured, sort_order, status, updated_at
            FROM cms_projects WHERE slug = ?
        `).bind(project.slug).first();
        return json({ project: projectFromRow(row) }, 201);
    }
    if (segments.length === 3 && segments[1] === "projects" && method === "GET") {
        const row = await env.DB.prepare(`
            SELECT slug, name, category, location_label, banner_label, location, summary, description,
                   page_title, seo_description, card_image, gallery_json, layout_image, map_image,
                   amenities_json, video_url, page_path, featured, sort_order, status, updated_at
            FROM cms_projects WHERE slug = ?
        `).bind(segments[2]).first();
        return row ? json({ project: projectFromRow(row) }) : json({ error: "Project not found." }, 404);
    }
    if (segments.length === 3 && segments[1] === "projects" && method === "PUT") {
        const project = validateProject({ ...(await readJson(request)), slug: segments[2] });
        if (!await env.DB.prepare("SELECT 1 FROM cms_projects WHERE slug = ?")
            .bind(segments[2]).first()) {
            return json({ error: "Project not found." }, 404);
        }
        await env.DB.prepare(`
            UPDATE cms_projects SET
                name = ?, category = ?, location_label = ?, banner_label = ?, location = ?, summary = ?,
                description = ?, page_title = ?, seo_description = ?, card_image = ?, gallery_json = ?,
                layout_image = ?, map_image = ?, amenities_json = ?, video_url = ?, featured = ?,
                sort_order = ?, status = ?, updated_at = ?
            WHERE slug = ?
        `).bind(
            project.name, project.category, project.locationLabel, project.bannerLabel,
            project.location, project.summary, project.description, project.pageTitle,
            project.seoDescription, project.cardImage, JSON.stringify(project.gallery),
            project.layoutImage, project.mapImage, JSON.stringify(project.amenities),
            project.videoUrl, Number(project.featured), project.sortOrder,
            project.status, new Date().toISOString(), project.slug
        ).run();
        const row = await env.DB.prepare(`
            SELECT slug, name, category, location_label, banner_label, location, summary, description,
                   page_title, seo_description, card_image, gallery_json, layout_image, map_image,
                   amenities_json, video_url, page_path, featured, sort_order, status, updated_at
            FROM cms_projects WHERE slug = ?
        `).bind(project.slug).first();
        return json({ project: projectFromRow(row) });
    }
    if (segments.length === 3 && segments[1] === "projects" && method === "DELETE") {
        const result = await env.DB.prepare(`
            UPDATE cms_projects SET status = 'deleted', updated_at = ?
            WHERE slug = ? AND status != 'deleted'
        `).bind(new Date().toISOString(), segments[2]).run();
        return result.meta.changes
            ? new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } })
            : json({ error: "Project not found." }, 404);
    }
    if (segments.length === 2 && segments[1] === "pages" && method === "GET") {
        const { results = [] } = await env.DB.prepare(`
            SELECT slug, path, label, title, seo_title, seo_description, content_json, status, updated_at
            FROM cms_pages ORDER BY label COLLATE NOCASE ASC
        `).all();
        return json({ pages: results.map(pageFromRow) });
    }
    if (segments.length === 3 && segments[1] === "pages" && method === "PUT") {
        return putPage(segments[2], await readJson(request), env);
    }
    if (segments.length === 2 && segments[1] === "settings" && method === "GET") {
        const { results = [] } = await env.DB.prepare("SELECT key, value FROM cms_settings").all();
        return json({ settings: Object.fromEntries(results.map(row => [row.key, row.value])) });
    }
    if (segments.length === 2 && segments[1] === "settings" && method === "PUT") {
        const body = await readJson(request);
        const fields = {
            officeAddress: ["Office address", 500],
            phone: ["Phone number", 40],
            whatsapp: ["WhatsApp number", 40],
            email: ["Contact email", 160],
            businessHours: ["Business hours", 160]
        };
        for (const [key, [label, maxLength]] of Object.entries(fields)) {
            const value = text(body[key] || "", label, maxLength);
            if (key === "email" && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
                throw new ValidationError("Contact email must be valid.");
            }
            if (["phone", "whatsapp"].includes(key) && value && !/^[+0-9()\-\s]{6,40}$/.test(value)) {
                throw new ValidationError(`${label} contains unsupported characters.`);
            }
            await env.DB.prepare(`
                INSERT INTO cms_settings (key, value, updated_at) VALUES (?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
            `).bind(key, value, new Date().toISOString()).run();
        }
        const { results = [] } = await env.DB.prepare("SELECT key, value FROM cms_settings").all();
        return json({ settings: Object.fromEntries(results.map(row => [row.key, row.value])) });
    }
    if (segments.length === 2 && segments[1] === "uploads" && method === "POST") {
        return uploadImage(request, env);
    }
    if (segments.length === 2 && segments[1] === "uploads" && method === "DELETE") {
        const body = await readJson(request);
        return deleteImage(body.path, env);
    }
    return null;
}

export async function handleCmsRequest(request, env) {
    if (!env?.DB) return json({ error: "CMS database binding is unavailable." }, 503);
    const url = new URL(request.url);
    let segments;
    try {
        segments = url.pathname.slice("/api/cms".length).split("/").filter(Boolean).map(decodeURIComponent);
    } catch {
        return json({ error: "The requested CMS path is invalid." }, 400);
    }
    try {
        if (segments[0] === "auth" && segments[1] === "login" && request.method === "POST") {
            return await login(request, env);
        }
        if (segments[0] === "auth" && segments[1] === "logout" && request.method === "POST") {
            return await logout(request, env);
        }
        if (segments[0] === "auth" && segments[1] === "session" && request.method === "GET") {
            return await loginSession(request, env);
        }
        const publicResponse = await handlePublicApi(request, url, env, segments);
        if (publicResponse) return publicResponse;
        if (segments[0] !== "admin") return json({ error: "CMS endpoint not found." }, 404);

        if (!sameOrigin(request) && !["GET", "HEAD"].includes(request.method)) {
            return json({ error: "A same-origin request is required." }, 403);
        }
        if (!await authenticate(request, env)) {
            const token = cookieValue(request, SESSION_COOKIE);
            return json(
                { error: "Authentication required." },
                401,
                token ? { "Set-Cookie": cookie("", 0) } : {}
            );
        }
        const adminResponse = await handleAdminApi(request, url, env, segments);
        return adminResponse || json({ error: "CMS endpoint not found." }, 404);
    } catch (error) {
        if (error instanceof Error &&
            (error.message.includes("BLOG_SLUG_RESERVED") ||
             error.message.includes("cms_blog_slug_locks.slug"))) {
            return json({ error: "A previously published Blog URL is permanently reserved." }, 409);
        }
        if (error instanceof ValidationError) return json({ error: error.message }, 400);
        if (schemaNotReady(error)) {
            return json({
                error: "CMS database schema is incomplete. Apply the documented D1 migrations."
            }, 503);
        }
        console.error("Cloudflare CMS request failed:", {
            name: error instanceof Error ? error.name : "UnknownError"
        });
        return json({ error: "The CMS request could not be completed." }, 500);
    }
}

export async function checkInquiryRateLimit(request, env, routeName) {
    const address = request.headers.get("cf-connecting-ip") || "unknown";
    const now = Date.now();
    const windowMs = 15 * 60 * 1000;
    const windowStartedAt = new Date(now).toISOString();
    const cutoff = new Date(now - windowMs).toISOString();
    await env.DB.prepare("DELETE FROM api_rate_limits WHERE window_started_at <= ?")
        .bind(cutoff).run();
    const result = await env.DB.prepare(`
        INSERT INTO api_rate_limits (address, route, window_started_at, requests)
        VALUES (?, ?, ?, 1)
        ON CONFLICT(address, route) DO UPDATE SET
            requests = CASE
                WHEN api_rate_limits.window_started_at <= ? THEN 1
                ELSE api_rate_limits.requests + 1
            END,
            window_started_at = CASE
                WHEN api_rate_limits.window_started_at <= ? THEN excluded.window_started_at
                ELSE api_rate_limits.window_started_at
            END
        RETURNING requests, window_started_at
    `).bind(address, routeName, windowStartedAt, cutoff, cutoff).first();
    if (Number(result.requests) <= 15) return null;
    const retryAfter = Math.max(1, Math.ceil(
        (Date.parse(result.window_started_at) + windowMs - now) / 1000
    ));
    return json({
        success: false,
        error: "Too many requests. Please try again later."
    }, 429, { "Retry-After": String(retryAfter) });
}

export { ALLOWED_BUDGETS, IMAGE_TYPES, json, readJson, text, validImagePath };
