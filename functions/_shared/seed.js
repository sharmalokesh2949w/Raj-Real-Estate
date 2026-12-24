// Loads the starting content once. Every statement fills gaps only, so running it twice changes nothing.
import { PROJECTS, SLIDES, VIDEOS, FAQS } from "./seed-data.js";
import { contentHtml } from "./html.js";

const VERSION = "2026-12-25";
let checked = false;

export async function ensureSeed(env) {
    if (checked) return;
    const DB = env.DB, done = await DB.prepare("SELECT value FROM cms_settings WHERE key = 'contentVersion'").first();
    if (done) { checked = true; return; }
    const at = new Date().toISOString(), run = [], item = (kind, title, data, i, status = "published") =>
        run.push(DB.prepare(`INSERT INTO cms_items (kind, title, data_json, sort_order, status, updated_at) SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM cms_items WHERE kind = ? AND title = ?)`).bind(kind, title, JSON.stringify(data), i, status, at, kind, title));
    const setting = (key, value) => run.push(DB.prepare("INSERT INTO cms_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING").bind(key, value, at));
    [["Home", "/"], ["About us", "/about"], ["Projects", "/projects", true], ["Why choose us", "/why-us"], ["Blog", "/blog"], ["Career", "/career"], ["Contact", "/contact"]].forEach(([t, href, mega], i) => item("menu", t, { href, mega: Boolean(mega) }, i));
    [["About us", "/about"], ["Why choose us", "/why-us"], ["Riyasat projects", "/Propertys/"], ["Blog", "/blog"], ["Career", "/career"], ["Contact", "/contact"]].forEach(([t, href], i) => item("footer", t, { href, group: "Company" }, i));
    item("announcement", "Site visits run every day, 9:30 am to 6:00 pm", { label: "Book a visit", to: "/contact", bg: "#c8981e", fg: "#15140f" }, 0);
    item("popup", "Looking for a plot?", { text: "Leave your number and we will call you back.", first: 3, every: 60, device: "all", pages: "", image: "", button: "Request a call back", askBudget: true, askProject: true }, 0);
    SLIDES.forEach((s, i) => item("slide", s.title, s.data, i));
    VIDEOS.forEach((v, i) => item("video", v.title, v.data, i));
    FAQS.forEach(([q, a], i) => item("faq", q, { a, where: ["home"] }, i));
    // Kept as drafts: there is no record that these customers agreed to be named.
    [["Sharma Lokesh", "Buying a plot in Navi Mumbai was a dream come true. The team made the entire registry process transparent and hassle-free."], ["Deepak Shandilya", "With their expert guidance, I invested in Neelkanth Nagar, and today it feels like one of the best investment decisions I've made."], ["Vikas", "I invested in a plot in Jaipur while living in another city. Their support made the entire process easy and stress-free."]]
        .forEach(([t, text], i) => item("testimonial", t, { text, place: "", consent: false, consentNote: "" }, i, "draft"));
    [["Navi Mumbai", "navi-mumbai", "/images/royalcrest/1.webp", "Plotted townships around Panvel and Khalapur, each with its MahaRERA number."], ["Jaipur", "jaipur", "/images/paradise/7.webp", "Gated townships at Chaksu, Vatika and the south of Jaipur."], ["Ajmer", "ajmer", "/images/aerocity/1.webp", "Plotted townships at Kishangarh, Ajmer."], ["Bhiwadi", "bhiwadi", "/images/bhumija/2.webp", "Plots near the Khushkhera and Tapukara industrial areas."], ["Dholera", "dholera", "/images/greenova/2.webp", ""]]
        .forEach(([name, slug, image, intro], i) => run.push(DB.prepare("INSERT OR IGNORE INTO cms_categories (kind, name, slug, intro, seo_title, seo_description, image, sort_order) VALUES ('project', ?, ?, ?, ?, ?, ?, ?)").bind(name, slug, intro, `Plots and projects in ${name}`, intro ? `${intro} Compare layouts and amenities, then book a site visit with Raj Real Estate.` : "", image, i)));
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
    checked = true;
}
export { contentHtml };
