import { BROCHURES, openBrochure, readPass, usePass } from "../_shared/brochures.js";
import { json } from "../_shared/cms.js";

const NO = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
const note = (status, title, text, slug) => new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><link rel="stylesheet" href="/css/site.css"></head><body><main class="wrap" style="padding-block:72px"><h1>${title}</h1><p class="lede">${text}</p><p><a class="btn" href="${slug ? `/projects/${slug}` : "/projects"}">${slug ? "Back to the project" : "See all projects"}</a></p></main></body></html>`, { status, headers: { ...NO, "Content-Type": "text/html; charset=utf-8" } });

async function answer({ request, env }) {
    const url = new URL(request.url), head = request.method === "HEAD"; let pass;
    try { pass = await readPass(env, url.searchParams.get("pass")); } catch (error) { console.error("Brochure pass could not be read:", error?.name); return note(503, "Please try again", "The brochure could not be opened just now. Try again in a minute."); }
    if (url.searchParams.has("status")) return pass ? json({ success: true, delivered: pass.downloads > 0 }) : json({ success: false }, 404);
    if (!pass) return note(404, "This link does not work", "Ask for the brochure from the project page and we will prepare it again.");
    if (!pass.open) return note(410, "This link has expired", "Download links work for a short time. Ask for the brochure again from the project page.", pass.project_slug);
    const { file, size } = BROCHURES[pass.project_slug], headers = { ...NO, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${file}"`, "Content-Length": String(size) };
    try {
        const pdf = await openBrochure(env, url.origin, pass.project_slug);
        if (head) return new Response(null, { headers });
        if (!await usePass(env, pass)) return note(410, "This link has expired", "Ask for the brochure again from the project page.", pass.project_slug);
        return new Response(pdf, { headers });
    } catch (error) {
        console.error("Brochure could not be opened:", pass.project_slug, String(error?.message || error?.name).slice(0, 120));
        return head ? new Response(null, { status: 503, headers: NO }) : note(503, "Please try again", "The brochure could not be opened just now. Your enquiry is saved. Try again in a minute, or call us.", pass.project_slug);
    }
}
export const onRequestGet = answer, onRequestHead = answer;
