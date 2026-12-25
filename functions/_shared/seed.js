// Loads the starting content once. Every statement fills gaps only, so running it twice changes nothing.
import { PROJECTS, SLIDES, VIDEOS, FAQS } from "./seed-data.js";
import { contentHtml, esc } from "./html.js";
import { CITY2, FAQ2, FIELDS, SETTINGS2, VIDEO2 } from "./content-2.js";

const VERSION = "2026-12-25";
const REDESIGN = "2026-12-25-redesign";
const BAR = { label: "Book a visit", to: "/contact", bg: "#c8981e", fg: "#15140f" };
const CITIES = [["Navi Mumbai", "navi-mumbai", "/images/royalcrest/1.webp", "Plotted townships around Panvel and Khalapur, each with its MahaRERA number."], ["Jaipur", "jaipur", "/images/paradise/7.webp", "Gated townships at Chaksu, Vatika and the south of Jaipur."], ["Ajmer", "ajmer", "/images/aerocity/1.webp", "Plotted townships at Kishangarh, Ajmer."], ["Bhiwadi", "bhiwadi", "/images/bhumija/2.webp", "Plots near the Khushkhera and Tapukara industrial areas."], ["Dholera", "dholera", "/images/greenova/2.webp", ""]];
let checked = false;

export async function ensureSeed(env) {
    if (checked) return;
    const DB = env.DB, done = await DB.prepare("SELECT value FROM cms_settings WHERE key = 'contentVersion'").first();
    if (done) { if (done.value < REDESIGN) await redesign(env); checked = true; return; }
    const at = new Date().toISOString(), run = [], item = (kind, title, data, i, status = "published") =>
        run.push(DB.prepare(`INSERT INTO cms_items (kind, title, data_json, sort_order, status, updated_at) SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM cms_items WHERE kind = ? AND title = ?)`).bind(kind, title, JSON.stringify(data), i, status, at, kind, title));
    const setting = (key, value) => run.push(DB.prepare("INSERT INTO cms_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING").bind(key, value, at));
    [["Home", "/"], ["About us", "/about"], ["Projects", "/projects", true], ["Why choose us", "/why-us"], ["Blog", "/blog"], ["Career", "/career"], ["Contact", "/contact"]].forEach(([t, href, mega], i) => item("menu", t, { href, mega: Boolean(mega) }, i));
    [["About us", "/about"], ["Why choose us", "/why-us"], ["Riyasat projects", "/Propertys/"], ["Blog", "/blog"], ["Career", "/career"], ["Contact", "/contact"]].forEach(([t, href], i) => item("footer", t, { href, group: "Company" }, i));
    item("announcement", "Site visits run every day, 9:30 am to 6:00 pm", BAR, 0);
    item("popup", "Looking for a plot?", { text: "Leave your number and we will call you back.", first: 3, every: 60, device: "all", pages: "", image: "", button: "Request a call back", askBudget: true, askProject: true }, 0);
    SLIDES.forEach((s, i) => item("slide", s.title, s.data, i));
    VIDEOS.forEach((v, i) => item("video", v.title, v.data, i));
    FAQS.forEach(([q, a], i) => item("faq", q, { a, where: ["home"] }, i));
    // Kept as drafts: there is no record that these customers agreed to be named.
    [["Sharma Lokesh", "Buying a plot in Navi Mumbai was a dream come true. The team made the entire registry process transparent and hassle-free."], ["Deepak Shandilya", "With their expert guidance, I invested in Neelkanth Nagar, and today it feels like one of the best investment decisions I've made."], ["Vikas", "I invested in a plot in Jaipur while living in another city. Their support made the entire process easy and stress-free."]]
        .forEach(([t, text], i) => item("testimonial", t, { text, place: "", consent: false, consentNote: "" }, i, "draft"));
    CITIES.forEach(([name, slug, image, intro], i) => run.push(DB.prepare("INSERT OR IGNORE INTO cms_categories (kind, name, slug, intro, seo_title, seo_description, image, sort_order) VALUES ('project', ?, ?, ?, ?, ?, ?, ?)").bind(name, slug, intro, `Plots and projects in ${name}`, intro ? `${intro} Compare layouts and amenities, then book a site visit with Raj Real Estate.` : "", image, i)));
    ["Mumbai Property Guide", "Panvel Property Guide", "Jaipur Property Guide", "Bhiwadi Property Guide", "Dholera Property Guide", "Investment Guide", "Home Buying"].forEach((name, i) => run.push(DB.prepare("INSERT OR IGNORE INTO cms_categories (kind, name, slug, sort_order) VALUES ('blog', ?, ?, ?)").bind(name, name.toLowerCase().replace(/ /g, "-"), i)));
    PROJECTS.forEach((p, i) => {
        const main = [p.city, p.type, p.developer, p.rera, p.reraStatus, p.hold, JSON.stringify(p.data)];
        if (p.isNew) {
            const bhumija = p.slug === "bhumija-sunrise", photos = p.data.gallery.map(g => g.src);
            run.push(DB.prepare(`INSERT OR IGNORE INTO cms_projects (slug, name, category, location, summary, description, page_title, seo_description, card_image, gallery_json, layout_image, page_path, featured, sort_order, status, updated_at, uid, city, property_type, developer_name, rera_number, rera_status, hold_note, data_json, approved_at, approved_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, lower(hex(randomblob(8))), ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
                .bind(p.slug, p.name, p.city.toLowerCase(), p.data.place, p.data.line, p.data.about, p.data.seoT, p.data.seoD, photos[0], JSON.stringify(photos), p.data.plan, `/projects/${p.slug}`, bhumija ? 1 : 0, 20 + i, bhumija ? "published" : "draft", at, ...main, bhumija ? "2026-12-24T20:37:00.000Z" : "", bhumija ? "Owner, by message" : ""));
        } else run.push(DB.prepare(`UPDATE cms_projects SET city = ?, property_type = ?, developer_name = ?, rera_number = ?, rera_status = ?, hold_note = ?, data_json = ?, featured = MAX(featured, ?), sort_order = ? WHERE slug = ? AND data_json = '{}'`).bind(...main, p.featured ? 1 : 0, 20 + i, p.slug));
        for (const g of [...p.data.gallery, ...(p.data.plan ? [{ src: p.data.plan, alt: `Layout plan of ${p.name}` }] : [])]) run.push(DB.prepare("INSERT OR IGNORE INTO cms_media (path, filename, mime, alt, project_slug, storage, created_at) VALUES (?, ?, 'image/webp', ?, ?, 'site', ?)").bind(g.src, g.src.slice(8).replace("/", "-"), g.alt, p.slug, at));
    });
    run.push(DB.prepare("INSERT OR IGNORE INTO cms_media (path, filename, mime, project_slug, storage, created_at) VALUES ('/files/bhumija-sunrise-brochure.pdf', 'bhumija-sunrise-brochure.pdf', 'application/pdf', 'bhumija-sunrise', 'site', ?)").bind(at));
    [["heroSeconds", "2"], ["contactButtons", "on"], ["contactSide", "right"], ["gtmId", "GTM-K7742G7F"], ["pixelId", "1845197563413180, 4652150238441772"], ["ga4Id", "G-H8ZHN78BWP, G-FL9ZWFEZ98"], ["instagram", "https://www.instagram.com/rajrealestate__/"], ["facebook", "https://www.facebook.com/people/Raj-real-estate/61592731174081/"], ["seoTitleSuffix", " | Raj Real Estate"], ["defaultSocialImage", "/images/royalcrest/1.png"], ["contentVersion", VERSION]].forEach(([k, v]) => setting(k, v));
    await DB.batch(run);
    await redesign(env);
    checked = true;
}

// The December 2026 redesign. It adds missing content and replaces only text that is still exactly as it was first loaded,
// so anything changed in the CMS stays as the owner left it.
async function redesign(env) {
    const DB = env.DB, at = new Date().toISOString(), run = [], blocks = t => esc(t).split(/\n+/).filter(Boolean).map(x => `<p>${x}</p>`).join("\n");
    const swap = (kind, title, before, after) => run.push(DB.prepare("UPDATE cms_items SET data_json = ?, updated_at = ? WHERE kind = ? AND title = ? AND data_json = ?").bind(JSON.stringify(after), at, kind, title, JSON.stringify(before)));
    const add = (kind, title, data, i) => run.push(DB.prepare("INSERT INTO cms_items (kind, title, data_json, sort_order, status, updated_at) SELECT ?, ?, ?, ?, 'published', ? WHERE NOT EXISTS (SELECT 1 FROM cms_items WHERE kind = ? AND title = ?)").bind(kind, title, JSON.stringify(data), i, at, kind, title));
    for (const [key, value] of Object.entries(SETTINGS2)) run.push(DB.prepare("INSERT INTO cms_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING").bind(key, value, at));
    // Pages with their own address that the CMS did not list before.
    for (const [slug, label, title, description] of [["faqs", "Questions buyers ask", "Questions about buying a plot", "Answers on RERA, JDA approval, documents, plot sizes, total cost, site visits and registration for people buying a plot in Rajasthan or Navi Mumbai."], ["blog", "Blog page", "Property guides for plot buyers", "Plain guides to choosing, checking and buying a plot in Jaipur, Navi Mumbai, Ajmer and Bhiwadi, from Raj Real Estate."], ["terms", "Terms and conditions", "Terms and conditions", "The terms for using rajrealestate.co, including enquiries, payments and project information."], ["disclaimer", "Disclaimer", "Property disclaimer", "What to check yourself before you buy a property listed on rajrealestate.co, and what our pictures, prices and plans do and do not tell you."]])
        run.push(DB.prepare("INSERT OR IGNORE INTO cms_pages (slug, path, label, title, seo_title, seo_description, content_json, status, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'published', ?)").bind(slug, `/${slug}`, label, label, title, description, JSON.stringify(FIELDS[slug]), at));
    const pages = (await DB.prepare("SELECT slug, content_json FROM cms_pages WHERE slug IN ('index', 'about', 'why-us')").all()).results;
    for (const row of pages) {
        let had = {}; try { had = JSON.parse(row.content_json) || {}; } catch { /* unreadable, so nothing to keep */ }
        const own = Object.fromEntries(Object.entries(had).filter(([, v]) => Array.isArray(v) ? v.length : v)), old = {};
        if (own.founderText) old.founderHtml = blocks(own.founderText);
        if (row.slug === "about") { if (own.newTitle) old.aboutTitle = own.newTitle; if (own.newText) old.aboutHtml = blocks(own.newText); if (own.newVision) old.visionText = own.newVision; if (own.newMission) old.missionText = own.newMission; }
        if (own.newReasons) old.bodyHtml = own.newReasons.map(r => `<h2>${esc(r[0])}</h2><p>${esc(r[1])}</p>`).join("\n");
        run.push(DB.prepare("UPDATE cms_pages SET content_json = ?, updated_at = ? WHERE slug = ? AND content_json = ?").bind(JSON.stringify({ ...FIELDS[row.slug], ...old, ...own }), at, row.slug, row.content_json));
    }
    // Four short questions make way for the fifteen fuller ones. They are kept in the archive.
    for (const [q, a] of FAQS) run.push(DB.prepare("UPDATE cms_items SET status = 'archived', updated_at = ? WHERE kind = 'faq' AND title = ? AND data_json = ?").bind(at, q, JSON.stringify({ a, where: ["home"] })));
    FAQ2.forEach(([q, a, topic, home, link = "", linkText = ""], i) => add("faq", q, { a, topic, where: home ? ["home"] : [], link, linkText }, i));
    for (const v of VIDEOS) if (VIDEO2[v.data.id]) swap("video", v.title, v.data, { ...v.data, ...VIDEO2[v.data.id] });
    swap("announcement", "Site visits run every day, 9:30 am to 6:00 pm", BAR, { ...BAR, bg: "#efe8db", fg: "#1d1c1a" });
    add("footer", "Questions buyers ask", { href: "/faqs", group: "Company" }, 3);
    for (const [, slug, , intro] of CITIES) if (CITY2[slug]) run.push(DB.prepare("UPDATE cms_categories SET intro = ? WHERE kind = 'project' AND slug = ? AND intro = ?").bind(CITY2[slug], slug, intro));
    // The villa's first picture showed the kitchen while its description said "front of the villa".
    const villa = PROJECTS.find(p => p.slug === "riyasatsankalpvilla");
    if (villa) { const g = villa.data.gallery, front = g.find(x => /\/16\.webp$/.test(x.src)), kitchen = g.find(x => /\/13\.webp$/.test(x.src)); if (front && kitchen) run.push(DB.prepare("UPDATE cms_projects SET data_json = ?, updated_at = ? WHERE slug = ? AND data_json = ?").bind(JSON.stringify({ ...villa.data, gallery: [{ ...front, alt: "Front of the villa" }, { ...kitchen, alt: "Kitchen" }, ...g.filter(x => x !== front && x !== kitchen)] }), at, villa.slug, JSON.stringify(villa.data))); }
    run.push(DB.prepare("UPDATE cms_settings SET value = ?, updated_at = ? WHERE key = 'contentVersion'").bind(REDESIGN, at));
    await DB.batch(run);
}
export { contentHtml };
