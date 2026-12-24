import { scrypt } from "scrypt-js";

const SESSION_COOKIE = "raj_cms_session";
const SESSION_DURATION_SECONDS = 8 * 60 * 60;
const SESSION_DURATION_MS = SESSION_DURATION_SECONDS * 1000;
const JSON_BODY_LIMIT = 256 * 1024;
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
        SELECT admins.id, admins.email, admins.role, admins.name, admins.must_change_password
        FROM cms_sessions
        JOIN admins ON admins.id = cms_sessions.admin_id
        WHERE cms_sessions.token_hash = ? AND cms_sessions.expires_at > ? AND admins.active = 1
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
    return row
        ? { ...row, featured_image: normalizeImagePath(row.featured_image) }
        : row;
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
        FROM admins WHERE email = ? COLLATE NOCASE AND active = 1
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
    await env.DB.prepare("UPDATE admins SET last_login_at = ? WHERE id = ?").bind(now.toISOString(), admin.id).run();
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
                SELECT slug, title, excerpt, content, category, featured_image, published_at
                FROM cms_blog_posts WHERE status = 'published' AND archived_at = ''
                ORDER BY published_at DESC, title COLLATE NOCASE ASC
            `).all();
            return json({ posts: results.map(blogFromRow) });
        }
        if (segments[1] === "blog" && segments.length === 3) {
            const post = await env.DB.prepare(`
                SELECT slug, title, excerpt, content, category, featured_image, published_at
                FROM cms_blog_posts WHERE slug = ? AND status = 'published'
            `).bind(segments[2]).first();
            return post
                ? json({ post: blogFromRow(post) })
                : json({ error: "Blog post not found." }, 404);
        }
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

        // Signed-in requests are served by functions/api/cms/admin, which checks the role on every route.
        return json({ error: "CMS endpoint not found." }, 404);
    } catch (error) {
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

export {
    ALLOWED_BUDGETS, IMAGE_TYPES, authenticate, base64Url, bytesToHex, cookieValue, hashToken, json, readJson,
    sameOrigin, schemaNotReady, SESSION_COOKIE, text, validImagePath, verifyPassword
};
