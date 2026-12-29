// Project brochures. The PDFs sit encrypted in /vault and are opened only for a visitor whose enquiry has been saved.
// To change a brochure, run scripts/seal-brochures.py and copy the size it prints.
export const BROCHURES = {
    "the-riyasat-sankalp": { file: "The-Riyasat-Sankalp-Brochure.pdf", size: 6755177 },
    "riyasat-bliss": { file: "Riyasat-Bliss-Brochure.pdf", size: 6306268 },
    "riyasat-royalcrest": { file: "Riyasat-Royalcrest-Brochure.pdf", size: 2731139 },
    "riyasat-montera": { file: "Riyasat-Montera-Brochure.pdf", size: 4389159 },
    "happy-greenova-city": { file: "Happy-Greenova-City-Brochure.pdf", size: 5765904 }
};
export const brochureFor = slug => Object.hasOwn(BROCHURES, slug) ? BROCHURES[slug] : null;
export const BROCHURE_SOURCE = "Website - Brochure Download";
export const BROCHURE_NOTICE = "Raj Real Estate will use these details to call or message you about this property enquiry.";
const MINUTES = 15, TIMES = 5;

const bytes = base64 => Uint8Array.from(atob(base64), c => c.charCodeAt(0));
const hash = async token => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))].map(x => x.toString(16).padStart(2, "0")).join("");

// A pass opens one project's brochure, for the enquiry it was given to, for a short time.
export async function givePass(env, inquiryId, slug) {
    const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), now = Date.now();
    await env.DB.batch([
        env.DB.prepare("DELETE FROM brochure_passes WHERE expires_at < ?").bind(new Date(now - 864e5).toISOString()),
        env.DB.prepare("INSERT INTO brochure_passes (token_hash, inquiry_id, project_slug, expires_at, created_at) VALUES (?, ?, ?, ?, ?)").bind(await hash(token), inquiryId, slug, new Date(now + MINUTES * 6e4).toISOString(), new Date(now).toISOString())
    ]);
    return { url: `/api/brochure?pass=${token}`, file: BROCHURES[slug].file };
}
export async function readPass(env, token) {
    if (!/^[\w-]{43}$/.test(token || "")) return null;
    const row = await env.DB.prepare("SELECT token_hash, inquiry_id, project_slug, expires_at, downloads FROM brochure_passes WHERE token_hash = ?").bind(await hash(token)).first();
    return row && brochureFor(row.project_slug) ? { ...row, open: row.expires_at > new Date().toISOString() && row.downloads < TIMES } : null;
}
// Counts the download. Two requests at once cannot both take the last one.
export async function usePass(env, pass) {
    const used = await env.DB.prepare("UPDATE brochure_passes SET downloads = downloads + 1 WHERE token_hash = ? AND downloads < ? AND expires_at > ? RETURNING downloads").bind(pass.token_hash, TIMES, new Date().toISOString()).first();
    if (used?.downloads === 1) await env.DB.prepare("INSERT INTO inquiry_events (inquiry_id, kind, body, author, created_at) VALUES (?, 'brochure', ?, 'Website', ?)").bind(pass.inquiry_id, `Brochure downloaded: ${BROCHURES[pass.project_slug].file}`, new Date().toISOString()).run().catch(() => {});
    return Boolean(used);
}
export async function openBrochure(env, origin, slug) {
    const place = env.GITHUB_ENVIRONMENT || "local", asset = name => env.ASSETS.fetch(new Request(new URL(`/vault/${name}`, origin)));
    if (!env.BROCHURE_KEY) throw new Error("BROCHURE_KEY is not set");
    const [keys, sealed] = await Promise.all([asset("keys.json"), asset(`${slug}.bin`)]);
    if (!keys.ok || !sealed.ok) throw new Error("brochure file is missing");
    const wrapped = (await keys.json())[place]?.[slug]; if (!wrapped) throw new Error("no brochure key for this environment");
    const own = await crypto.subtle.importKey("pkcs8", bytes(env.BROCHURE_KEY), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["decrypt"]);
    const key = await crypto.subtle.importKey("raw", await crypto.subtle.decrypt({ name: "RSA-OAEP" }, own, bytes(wrapped)), "AES-GCM", false, ["decrypt"]);
    const data = new Uint8Array(await sealed.arrayBuffer());
    // This fails if the file is damaged, or belongs to another project.
    const pdf = await crypto.subtle.decrypt({ name: "AES-GCM", iv: data.subarray(0, 12), additionalData: new TextEncoder().encode(slug) }, key, data.subarray(12));
    if (pdf.byteLength !== BROCHURES[slug].size) throw new Error("brochure size does not match");
    return pdf;
}
