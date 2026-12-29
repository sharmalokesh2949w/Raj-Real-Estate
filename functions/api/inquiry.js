import { ALLOWED_BUDGETS, checkInquiryRateLimit, json, readJson, text, ValidationError } from "../_shared/cms.js";
import { sendAlert } from "../_shared/leads.js";
import { BROCHURE_NOTICE, BROCHURE_SOURCE, brochureFor, givePass } from "../_shared/brochures.js";

const optional = (body, key, label, max) => text(body[key] === undefined || body[key] === null ? "" : String(body[key]), label, max);
const short = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";

export function cleanPhone(raw, code) {
    const value = text(raw, "Phone number", 40, { required: true });
    if (!/^\+?[\d\s().-]+$/.test(value)) throw new ValidationError("Enter a phone number using digits.");
    let digits = value.replace(/\D/g, ""), country = "";
    if (value.startsWith("+")) country = "";
    else if (/^\+\d{1,4}$/.test(code || "")) { country = code; digits = code.slice(1) + digits.replace(/^0+/, ""); }
    else if (digits.length === 10) { country = "+91"; digits = `91${digits}`; }
    if (digits.length < 8 || digits.length > 15) throw new ValidationError("Enter a complete phone number, with the country code if it is outside India.");
    if (country === "+91" && !/^91[6-9]\d{9}$/.test(digits)) throw new ValidationError("Enter a 10-digit Indian mobile number, or choose another country code.");
    return { phone: country ? `${country} ${digits.slice(country.length - 1)}` : value, digits, country };
}

// A brochure request has its own rules: a real name, an Indian mobile number and a message.
function brochureRules(body) {
    const name = text(body.name, "Name", 120, { required: true }), message = text(body.message, "Enquiry", 3000, { required: true }), phone = String(body.phone ?? "").trim();
    if (!/\p{L}.*\p{L}/u.test(name) || /[\d<>@{}\[\]\\\/]/.test(name)) throw new ValidationError("Enter your full name.");
    if (!/^[\d\s()+.-]+$/.test(phone) || !/^(?:\+?91|0)?[6-9]\d{9}$/.test(phone.replace(/[\s().-]/g, ""))) throw new ValidationError("Enter a 10-digit Indian mobile number.");
    if (!/[\p{L}\p{N}]/u.test(message)) throw new ValidationError("Tell us what you would like to know.");
    return phone.replace(/\D/g, "").slice(-10);
}

async function passedTurnstile(env, token, request) {
    if (!env.TURNSTILE_SECRET || !env.TURNSTILE_SITE_KEY) return true;
    if (!token) return false;
    try {
        const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
            method: "POST", signal: AbortSignal.timeout(6000), headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ secret: env.TURNSTILE_SECRET, response: token, remoteip: request.headers.get("cf-connecting-ip") || undefined })
        });
        return Boolean((await response.json()).success);
    } catch { return true; } // If the check itself is down, a real enquiry is worth more than a blocked one.
}

// Runs only after the enquiry is stored. If the pass cannot be made, the visitor is told so and can try again.
async function download(env, id, lead) {
    if (!lead.brochure) return {};
    try { return { download: await givePass(env, id, lead.projectSlug) }; } catch (error) { console.error("Brochure pass failed for enquiry", id, error?.name); return { download: null }; }
}

export async function onRequestPost(context) {
    const { request, env } = context;
    if (!env.DB) return json({ success: false, error: "Enquiry storage is unavailable." }, 503);
    let limited;
    try { limited = await checkInquiryRateLimit(request, env, "inquiry"); } catch (error) {
        console.error("Enquiry rate limiting failed:", error?.name);
        return json({ success: false, error: "Enquiry storage is temporarily unavailable. Please try again." }, 503);
    }
    if (limited) return limited;
    let lead;
    try {
        const body = await readJson(request), current = body.v === 2;
        // A hidden field that people never see. Bots that fill it get a normal-looking answer.
        if (short(body.website, 200)) return body.brochure === true ? json({ success: false, error: "We could not save this. Please try again, or call us." }, 400) : json({ success: true, message: "Inquiry saved successfully." }, 201);
        const wanted = body.brochure === true ? brochureFor(short(body.projectSlug, 100)) : null;
        if (body.brochure === true && !wanted) throw new ValidationError("This brochure is not available.");
        const phone = wanted ? cleanPhone(brochureRules(body), "+91") : cleanPhone(String(body.phone ?? ""), body.countryCode);
        lead = {
            name: text(body.name, "Name", 120, { required: true }), ...phone, email: optional(body, "email", "Email", 160), message: optional(body, "message", "Message", 5000),
            budget: optional(body, "budget", "Budget", 40), projectName: optional(body, "projectName", "Project", 120), projectSlug: short(body.projectSlug, 100), location: short(body.location, 80),
            sourceForm: wanted ? BROCHURE_SOURCE : text(body.sourceForm || body.formType || "Website enquiry", "Source form", 120, { required: true }), brochure: wanted?.file || "", sourcePage: text(body.sourcePage || "/", "Source page", 300, { required: true }),
            landingPage: short(body.landingPage, 300), referrer: short(body.referrer, 300), utm: ["source", "medium", "campaign", "term", "content"].map(k => short(body.utm?.[k], 200)),
            clickId: short(body.clickId, 300), firstVisitAt: /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(body.firstVisitAt || "") ? body.firstVisitAt : "",
            consentText: wanted ? BROCHURE_NOTICE : body.consent === true ? short(body.consentText, 400) : "", key: /^[\w-]{16,64}$/.test(body.submitKey || "") ? body.submitKey : ""
        };
        if (lead.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.email)) throw new ValidationError("Enter a valid email address.");
        if (lead.budget && !ALLOWED_BUDGETS.has(lead.budget)) throw new ValidationError("Choose a valid budget.");
        if (current && !lead.consentText) throw new ValidationError("Tick the box so we may contact you.");
        if (!await passedTurnstile(env, short(body.turnstile, 4000), request)) return json({ success: false, error: "The security check did not finish. Please try again.", retry: true }, 400);
    } catch (error) {
        if (error instanceof ValidationError) return json({ success: false, error: error.message }, 400);
        return json({ success: false, error: "Enquiry details are invalid." }, 400);
    }
    try {
        const at = new Date().toISOString();
        if (lead.projectSlug) {
            const project = await env.DB.prepare("SELECT name, city, status, archived_at FROM cms_projects WHERE slug = ?").bind(lead.projectSlug).first();
            if (lead.brochure && (!project || project.status !== "published" || project.archived_at)) return json({ success: false, error: "This brochure is not available." }, 400);
            if (project) { lead.projectName = project.name; lead.location ||= project.city; } else lead.projectSlug = "";
        }
        // The same person sending the same enquiry twice within two minutes is one enquiry. For a brochure it is half an hour, and they still get the file.
        const recent = await env.DB.prepare(`SELECT id, submitted_at FROM inquiries WHERE brochure_file = ? AND ((submit_key <> '' AND submit_key = ?) OR (phone_digits = ? AND project_name = ? AND submitted_at > ?)) ORDER BY id DESC LIMIT 1`)
            .bind(lead.brochure, lead.key, lead.digits, lead.projectName, new Date(Date.now() - (lead.brochure ? 1800000 : 120000)).toISOString()).first();
        if (recent) return json({ success: true, message: "Inquiry saved successfully.", inquiry: { id: recent.id, submittedAt: recent.submitted_at }, repeat: true, ...await download(env, recent.id, lead) });
        const saved = await env.DB.prepare(`INSERT INTO inquiries (name, phone, email, message, budget, project_name, source_form, source_page, status, submitted_at, lead_stage, country_code, phone_digits, project_slug, location,
                landing_page, referrer, utm_source, utm_medium, utm_campaign, utm_term, utm_content, click_id, first_visit_at, consent_text, consent_at, submit_key, updated_at, brochure_file)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, 'new', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id`)
            .bind(lead.name, lead.phone, lead.email, lead.message, lead.budget, lead.projectName, lead.sourceForm, lead.sourcePage, at, lead.country, lead.digits, lead.projectSlug, lead.location,
                lead.landingPage, lead.referrer, ...lead.utm, lead.clickId, lead.firstVisitAt, lead.consentText, lead.consentText ? at : "", lead.key, at, lead.brochure).first();
        if (!saved) {
            // Another request with the same key was stored a moment ago.
            const twin = lead.brochure ? await env.DB.prepare("SELECT id FROM inquiries WHERE submit_key = ? AND brochure_file = ?").bind(lead.key, lead.brochure).first() : null;
            if (lead.brochure && !twin) return json({ success: false, error: "We could not save this. Please try again, or call us." }, 409);
            return json({ success: true, message: "Inquiry saved successfully.", repeat: true, ...(twin ? await download(env, twin.id, lead) : {}) });
        }
        context.waitUntil?.(sendAlert(env, saved.id, lead));
        return json({ success: true, message: "Inquiry saved successfully.", inquiry: { id: saved.id, submittedAt: at }, ...await download(env, saved.id, lead) }, 201);
    } catch (error) {
        console.error("Enquiry persistence failed:", error?.name);
        return json({ success: false, error: "Enquiry storage is temporarily unavailable. Please try again." }, 503);
    }
}
