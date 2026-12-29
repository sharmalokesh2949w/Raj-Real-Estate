// End-to-end checks against a running copy of the site (local D1, started from the old schema with old rows).
// Run: BASE_URL=http://127.0.0.1:8780 OWNER_EMAIL=... OWNER_PASSWORD=... node --test tests/system.live.test.js
const test = require("node:test"), assert = require("node:assert/strict");
const BASE = process.env.BASE_URL, live = { skip: BASE ? false : "BASE_URL is not set" };
if (BASE && !/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(BASE) && process.env.ALLOW_REMOTE !== "preview") throw new Error("These tests write data. They run on a local copy only.");
const OLD = process.env.OWNER_PASSWORD, NEW = "green gate and wide road 2027", jar = {};
async function call(path, { as, method = "GET", body, headers = {}, raw } = {}) {
    const h = { ...headers };
    if (method !== "GET") h.Origin ??= BASE;
    if (as && jar[as]) h.Cookie = jar[as];
    if (body && !(body instanceof FormData)) { h["Content-Type"] = "application/json"; body = JSON.stringify(body); }
    const r = await fetch(BASE + path, { method, body, headers: h, redirect: "manual" });
    const type = r.headers.get("content-type") || "";
    return { status: r.status, headers: r.headers, data: raw ? Buffer.from(await r.arrayBuffer()) : type.includes("json") ? await r.json() : await r.text() };
}
const A = (path, o) => call("/api/cms/admin/" + path, o);
async function login(as, email, password) {
    const r = await call("/api/cms/auth/login", { method: "POST", body: { email, password } });
    if (r.status === 200) jar[as] = r.headers.getSetCookie()[0].split(";")[0];
    return r;
}
let leadsBefore, uid, pageUid, slideCount;
const lead = (o = {}) => ({ v: 2, name: "Asha Test", phone: "98290 11111", countryCode: "+91", consent: true, consentText: "Raj Real Estate may call or message me about this enquiry.", sourceForm: "Project page", sourcePage: "/projects/heritage", submitKey: crypto.randomUUID(), website: "", ...o });

test("database health", live, async () => { const r = await call("/api/health"); assert.equal(r.status, 200); });
test("the CMS refuses visitors who are not signed in, on every module", live, async () => {
    for (const p of ["me", "summary", "projects", "posts", "pages", "items?kind=slide", "media", "leads", "leads/1", "settings", "users", "activity", "categories", "redirects", "careers", "links"]) assert.equal((await A(p)).status, 401, p);
    assert.equal((await A("leads/export", { method: "POST" })).status, 401);
});
test("a wrong password is refused", live, async () => assert.equal((await login("x", process.env.OWNER_EMAIL, "wrong-password-123")).status, 401));
test("the old owner login works and must choose a new password first", live, async () => {
    const r = await login("owner", process.env.OWNER_EMAIL, OLD);
    assert.equal(r.status, 200); assert.match(r.headers.getSetCookie()[0], /HttpOnly/i); assert.match(r.headers.getSetCookie()[0], /SameSite=Strict/i);
    assert.equal((await A("me", { as: "owner" })).data.user.role, "owner");
    assert.equal((await A("leads", { as: "owner" })).status, 403);
    assert.equal((await A("password", { as: "owner", method: "POST", body: { current: OLD, next: "short" } })).status, 400);
    assert.equal((await A("password", { as: "owner", method: "POST", body: { current: "not it at all", next: NEW } })).status, 400);
    assert.equal((await A("password", { as: "owner", method: "POST", body: { current: OLD, next: NEW } })).status, 200);
    assert.equal((await login("old", process.env.OWNER_EMAIL, OLD)).status, 401);
    const l = await A("leads", { as: "owner" }); assert.equal(l.status, 200); leadsBefore = l.data.total;
});
test("old enquiries keep their data and old closed ones say so", live, async () => {
    const l = (await A("leads", { as: "owner" })).data.leads; assert.equal(l.length, 8);
    assert.equal(l.filter(x => x.lead_stage === "closed_old").length, 5); assert.equal(l.filter(x => x.lead_stage === "contacted").length, 3);
});
test("requests from another website are refused", live, async () => assert.equal((await A("settings", { as: "owner", method: "PUT", body: { heroSeconds: 5 }, headers: { Origin: "https://evil.example" } })).status, 403));
test("Owner, Editor and Sales see only what they should", live, async () => {
    for (const role of ["editor", "sales"]) {
        const u = await A("users", { as: "owner", method: "POST", body: { name: role, email: `${role}@example.test`, role } }); assert.equal(u.status, 201);
        assert.equal((await login(role, `${role}@example.test`, u.data.temporaryPassword)).status, 200);
        assert.equal((await A("summary", { as: role })).status, 403, "must change password");
        assert.equal((await A("password", { as: role, method: "POST", body: { current: u.data.temporaryPassword, next: "another long phrase 99" } })).status, 200);
    }
    const expect = { editor: { projects: 200, posts: 200, media: 200, leads: 403, "leads/1": 403, settings: 403, users: 403, activity: 403, redirects: 403, careers: 403 }, sales: { leads: 200, "leads/1": 200, posts: 403, media: 403, "projects/heritage": 403, settings: 403, users: 403, pages: 403, "items?kind=slide": 403, links: 403 } };
    for (const [role, list] of Object.entries(expect)) for (const [p, s] of Object.entries(list)) assert.equal((await A(p, { as: role })).status, s, `${role} ${p}`);
    assert.equal((await A("leads/export", { as: "sales", method: "POST" })).status, 403);
    assert.equal((await A("leads/export", { as: "editor", method: "POST" })).status, 403);
    assert.equal((await A("users", { as: "editor", method: "POST", body: { name: "x", email: "x@x.co", role: "owner" } })).status, 403);
    const s = (await A("summary", { as: "editor" })).data; assert.equal(s.latest, undefined); assert.equal(s.stages, undefined);
    const p = (await A("projects", { as: "sales" })).data.projects[0]; assert.deepEqual(Object.keys(p).sort(), ["city", "name", "slug"]);
    const me = (await A("users", { as: "owner" })).data.users.find(x => x.role === "owner");
    assert.equal((await A("users/" + me.id, { as: "owner", method: "PATCH", body: { role: "sales" } })).status, 400, "last owner stays");
});
test("a website enquiry is stored with its source and consent, once", live, async () => {
    const b = lead({ projectSlug: "riyasat-montera", budget: "₹40–60 Lakh", utm: { source: "facebook", medium: "paid", campaign: "Navi Mumbai launch" }, clickId: "fbclid:abc", landingPage: "/projects/navi-mumbai?utm_source=facebook", referrer: "https://www.facebook.com/", firstVisitAt: "2026-12-24T10:00:00.000Z" });
    const [x, y] = await Promise.all([call("/api/inquiry", { method: "POST", body: b }), call("/api/inquiry", { method: "POST", body: b })]);
    assert.ok(x.data.success && y.data.success);
    assert.ok((await call("/api/inquiry", { method: "POST", body: b })).data.success);
    const l = (await A("leads", { as: "owner" })).data; assert.equal(l.total, leadsBefore + 1);
    const d = (await A("leads/" + l.leads[0].id, { as: "owner" })).data.lead;
    assert.equal(d.project_name, "Riyasat Montera"); assert.equal(d.utm_campaign, "Navi Mumbai launch"); assert.equal(d.click_id, "fbclid:abc"); assert.equal(d.lead_stage, "new"); assert.ok(d.consent_at); assert.match(d.phone, /^\+91/); assert.equal(d.notify_status, "not_configured"); assert.equal(d.location, "Navi Mumbai");
});
test("enquiry rules: consent, phone, honeypot, international, repeat number", live, async () => {
    const send = o => call("/api/inquiry", { method: "POST", body: lead(o), headers: { "CF-Connecting-IP": "203.0.113." + Math.ceil(Math.random() * 250) } });
    assert.equal((await send({ consent: false })).status, 400); assert.equal((await send({ phone: "12345" })).status, 400); assert.equal((await send({ name: "" })).status, 400); assert.equal((await send({ email: "nope" })).status, 400);
    const n = (await A("leads", { as: "owner" })).data.total;
    await send({ website: "spam.example", phone: "9829012121" }); assert.equal((await A("leads", { as: "owner" })).data.total, n, "honeypot is not stored");
    assert.ok((await send({ phone: "50 123 4567", countryCode: "+971", name: "Dubai Buyer" })).data.success);
    assert.ok((await send({ phone: "+919829011111", projectSlug: "heritage", name: "Asha again" })).data.success);
    const l = (await A("leads", { as: "owner" })).data; assert.equal(l.total, n + 2, "kept separate, never merged"); assert.ok(l.leads.find(x => x.name === "Asha again").same_phone > 1);
    assert.match(l.leads.find(x => x.name === "Dubai Buyer").phone, /^\+971/);
});
test("the older form format still works", live, async () => {
    const r = await call("/api/popupinquiry", { method: "POST", body: { name: "Old Form", phone: "9829033333", budget: "₹20–40 Lakh", sourceForm: "Homepage popup", sourcePage: "/" } }); assert.equal(r.status < 300, true, JSON.stringify(r.data));
});
test("a sales person works an enquiry through stages, notes, follow-up and assignment", live, async () => {
    const d = (await A("leads?q=Dubai", { as: "sales" })).data, id = d.leads[0].id, who = d.team.find(t => t.name === "sales").id;
    assert.equal((await A("leads/" + id, { as: "sales", method: "PATCH", body: { stage: "visit", assignedTo: who, followUp: "2027-01-05", note: "Wants a weekend visit" } })).status, 200);
    for (const s of ["qualified", "negotiation", "lost", "contacted", "converted"]) assert.equal((await A("leads/" + id, { as: "sales", method: "PATCH", body: { stage: s } })).status, 200);
    assert.equal((await A("leads/" + id, { as: "sales", method: "PATCH", body: { stage: "nonsense" } })).status, 400);
    const x = (await A("leads/" + id, { as: "sales" })).data; assert.equal(x.lead.lead_stage, "converted"); assert.equal(x.lead.status, "closed"); assert.equal(x.lead.follow_up_on, "2027-01-05"); assert.equal(x.lead.assignee, "sales"); assert.equal(x.events.filter(e => e.kind === "stage").length, 6); assert.ok(x.events.some(e => e.body === "Wants a weekend visit"));
    for (const [q, n] of [["stage=converted", 1], ["who=" + who, 1], ["source=facebook", 1], ["q=zzz", 0], ["project=riyasat-montera", 1]]) assert.equal((await A("leads?" + q, { as: "sales" })).data.total, n, q);
});
test("the CSV export is safe to open in Excel and is logged", live, async () => {
    await call("/api/inquiry", { method: "POST", body: lead({ name: "=HYPERLINK(\"http://x\")", phone: "9829044444" }), headers: { "CF-Connecting-IP": "198.51.100.7" } });
    const r = await A("leads/export", { as: "owner", method: "POST" }); assert.match(r.headers.get("content-type"), /csv/); assert.match(r.data, /"'=HYPERLINK/); assert.doesNotMatch(r.data, /(^|,)"[=@]/m);
    assert.ok((await A("activity", { as: "owner" })).data.activity.some(a => a.action === "Exported enquiries"));
});
test("projects: Greenova cannot be published without evidence; a new project can go through the whole path", live, async () => {
    const g = await A("projects/happy-greenova-city/publish", { as: "owner", method: "POST" }); assert.equal(g.status, 422); assert.ok(g.data.missing.includes("No hold note") && g.data.missing.some(x => /RERA/.test(x)));
    assert.equal((await call("/projects/happy-greenova-city")).status, 404); assert.doesNotMatch((await call("/projects")).data + (await call("/sitemap.xml")).data, /greenova/i);
    assert.equal((await call("/projects/happy-greenova-city?preview=1")).status, 404, "a visitor cannot use preview"); assert.equal((await call("/projects/happy-greenova-city?preview=1", { as: "editor" })).status, 200);
    let r = await A("projects", { as: "editor", method: "POST", body: { name: "Test Greens", city: "Jaipur", type: "Residential plots" } }); assert.equal(r.status, 201); const s = r.data.slug;
    assert.equal((await A(`projects/${s}/publish`, { as: "editor", method: "POST" })).status, 422);
    const p = (await A("projects/" + s, { as: "editor" })).data.project; Object.assign(p, { developer: "Test Developer", rera: "RAJ/P/2026/0001", reraStatus: "registered" }); p.data = { place: "Chaksu", line: "A short line", about: "About it", gallery: [1, 2, 3, 4].map(n => ({ src: `/images/heritage/${n}.webp`, alt: "View " + n })), high: ["Near road"], plots: [[9, 15, 161.46]] };
    assert.equal((await A("projects/" + s, { as: "editor", method: "PUT", body: p })).status, 200);
    assert.equal((await A(`projects/${s}/approve`, { as: "editor", method: "POST" })).status, 403); assert.equal((await A(`projects/${s}/approve`, { as: "owner", method: "POST" })).status, 200);
    assert.equal((await A(`projects/${s}/publish`, { as: "editor", method: "POST" })).status, 200);
    const h = (await call("/projects/" + s)).data; assert.match(h, /RAJ\/P\/2026\/0001/); assert.doesNotMatch(h, /undefined|null|NaN|\[object/); assert.doesNotMatch(h, /<h2>(Amenities|What is nearby|Location|Video|Brochure)<\/h2>/, "empty sections stay hidden"); assert.match((await call("/projects/jaipur")).data, /Test Greens/); assert.match((await call("/sitemap.xml")).data, new RegExp(s));
    assert.equal((await A("projects/" + s, { as: "editor", method: "PUT", body: { ...p, rera: "OTHER" } })).status, 400, "editor cannot change RERA"); assert.equal((await A("projects/" + s, { as: "owner", method: "PUT", body: { ...p, developer: "" } })).status, 400, "live project keeps its rules");
    assert.equal((await A("projects/" + s, { as: "owner", method: "PUT", body: { ...p, slug: "test-greens-two" } })).status, 200); const m = await call("/projects/" + s + "?utm_source=a"); assert.equal(m.status, 301); assert.equal(m.headers.get("location"), "/projects/test-greens-two?utm_source=a");
    assert.equal((await A("projects/test-greens-two/duplicate", { as: "editor", method: "POST" })).status, 201); assert.equal((await A("projects/test-greens-two/archive", { as: "editor", method: "POST" })).status, 200); assert.equal((await call("/projects/test-greens-two")).status, 404);
    assert.equal((await A("projects/test-greens-two/restore", { as: "editor", method: "POST" })).status, 200);
});
test("Bhumija is live with its brochure label, and staff notes never leak", live, async () => {
    const r = await call("/projects/bhumija-sunrise"); assert.equal(r.status, 200); assert.match(r.data, /RAJ\/P\/2026\/5634/); assert.match(r.data, /printed in the developer/i);
    const notes = [];
    for (const p of (await A("projects", { as: "owner" })).data.projects) { const d = (await A("projects/" + p.slug, { as: "owner" })).data.project; const n = d.data.toConfirm; if (n && p.status === "published") notes.push([p.slug, Array.isArray(n) ? n.join(" ") : String(n)]); }
    for (const [slug, n] of notes) { const h = (await call("/projects/" + slug)).data + JSON.stringify((await call("/api/cms/public/projects/" + slug)).data) + JSON.stringify((await call("/api/cms/public/projects")).data); assert.ok(!h.includes(n.slice(0, 30)), slug); }
});
test("blog: write, clean, schedule, publish, lock, redirect, link by ID, archive", live, async () => {
    const link = (await A("links", { as: "editor" })).data.links.find(l => l.title === "Heritage").href;
    const content = `<h2>First</h2><p onclick="x()">Hello <a href="${link}">Heritage plots</a><script>alert(1)</script></p><table><tbody><tr><th>A</th></tr><tr><td>1</td></tr></tbody></table><div class="yt" data-yt="_ddxEjBm__0">YouTube video</div><p><a href="javascript:alert(1)">bad</a></p><img src="/images/heritage/1.webp" alt="Heritage gate" onerror="x()">`;
    let r = await A("posts", { as: "editor", method: "POST", body: { title: "Checking a plot", slug: "checking-a-plot", excerpt: "How to check.", content, category: "Home Buying", image: "/images/heritage/1.webp", date: "2026-12-25", data: { index: true, seoT: "Checking a plot before you buy it", alt: "Gate" } } }); assert.equal(r.status, 201, JSON.stringify(r.data)); uid = r.data.uid;
    const saved = (await A("posts/" + uid, { as: "editor" })).data.post; assert.doesNotMatch(saved.content, /script|onclick|onerror|javascript:/i); assert.match(saved.content, /<table/); assert.match(saved.content, /data-yt/);
    assert.equal((await call("/blog/checking-a-plot")).status, 404); assert.equal((await A(`posts/${uid}/schedule`, { as: "editor", method: "POST", body: { at: "2020-01-01" } })).status, 400); assert.equal((await A(`posts/${uid}/schedule`, { as: "editor", method: "POST", body: { at: new Date(Date.now() + 2500).toISOString() } })).status, 200); assert.equal((await call("/blog/checking-a-plot")).status, 404); await new Promise(o => setTimeout(o, 3000)); assert.equal((await call("/blog/checking-a-plot")).status, 200, "goes live at its time");
    assert.equal((await A(`posts/${uid}/publish`, { as: "editor", method: "POST" })).status, 200);
    const h = (await call("/blog/checking-a-plot")).data; assert.match(h, /href="\/projects\/heritage">Heritage plots/); assert.match(h, /<title>Checking a plot before you buy it/); assert.match(h, /<button class="film" data-yt="_ddxEjBm__0"/); assert.doesNotMatch(h, /cms:project/); assert.equal((h.match(/<h1[ >]/g) || []).length, 1);
    const p = (await A("posts/" + uid, { as: "editor" })).data.post; assert.equal((await A("posts/" + uid, { as: "editor", method: "PUT", body: { ...p, slug: "how-to-check" } })).status, 400, "address is locked"); assert.equal((await A("posts/" + uid, { as: "editor", method: "PUT", body: { ...p, slug: "how-to-check", changeAddress: true } })).status, 200); assert.equal((await call("/blog/checking-a-plot")).headers.get("location"), "/blog/how-to-check");
    const ref = await A("projects/heritage/unpublish", { as: "owner", method: "POST" }); assert.ok(ref.data.linkedFrom.includes("Checking a plot")); const h2 = (await call("/blog/how-to-check")).data; assert.match(h2, /Hello Heritage plots/, "link becomes plain text"); assert.equal((await A("projects/heritage/publish", { as: "owner", method: "POST" })).status, 422, "older projects also need the owner approval once"); await A("projects/heritage/approve", { as: "owner", method: "POST" }); await A("projects/heritage/publish", { as: "owner", method: "POST" }).then(x => assert.equal(x.status, 200, JSON.stringify(x.data)));
    assert.equal((await A(`posts/${uid}/duplicate`, { as: "editor", method: "POST" })).status, 201); assert.equal((await A(`posts/${uid}/archive`, { as: "editor", method: "POST" })).status, 200); assert.equal((await call("/blog/how-to-check")).status, 404); assert.equal((await A("posts/" + uid, { as: "editor", method: "DELETE" })).status, 404, "nothing is deleted for good");
});
test("page builder: a new location page with every section, working form and redirect", live, async () => {
    const sections = ["hero", "text", "imgtext", "projects", "faq", "video", "map", "form", "cta", "articles"].map(k => ({ k, h: "Heading " + k, t: k === "faq" ? "Is it real? | Yes" : k === "map" ? "Chaksu, Jaipur" : "Text", img: "/images/heritage/1.webp", alt: "Heritage gate", b: "Go", to: "/contact", city: "", v: "_ddxEjBm__0" }));
    let r = await A("pages", { as: "editor", method: "POST", body: { title: "Plots in Chaksu", template: "Location", sections, data: { index: true } } }); assert.equal(r.status, 201); pageUid = r.data.uid;
    assert.equal((await A(`pages/${pageUid}/publish`, { as: "editor", method: "POST" })).status, 422); const p = (await A("pages/" + pageUid, { as: "editor" })).data.page; p.data = { index: true, seoT: "Plots in Chaksu, Jaipur", seoD: "A description" }; await A("pages/" + pageUid, { as: "editor", method: "PUT", body: p });
    assert.equal((await call("/plots-in-chaksu")).status, 404); assert.equal((await A(`pages/${pageUid}/publish`, { as: "editor", method: "POST" })).status, 200);
    const h = (await call("/plots-in-chaksu")).data; for (const s of sections) if (s.k !== "") assert.ok(h.includes("Heading " + s.k), s.k); assert.match(h, /data-enquiry="Page: Plots in Chaksu"/); assert.equal((h.match(/<h1[ >]/g) || []).length, 1);
    await A("pages/" + pageUid, { as: "editor", method: "PUT", body: { ...p, slug: "chaksu-plots" } }); assert.equal((await call("/plots-in-chaksu")).headers.get("location"), "/chaksu-plots");
    assert.equal((await A("pages", { as: "editor", method: "POST", body: { title: "Admin", slug: "admin", template: "City", sections: [] } })).status, 400);
    assert.equal((await A("pages/core/about", { as: "editor", method: "PUT", body: { seoTitle: "About us test", seoDescription: "d", content: { aboutTitle: "Our changed heading" } } })).status, 200); assert.match((await call("/about")).data, /Our changed heading/);
});
test("homepage blocks: slides, bar, menu, FAQ, popup, video and testimonials follow the CMS", live, async () => {
    const get = async k => (await A("items?kind=" + k, { as: "editor" })).data.items, save = (k, x, o = {}) => A("items/" + x.id, { as: "editor", method: "PUT", body: { kind: k, title: x.title, data: x.data, status: x.status, starts: x.starts, ends: x.ends, ...o } });
    let h = (await call("/")).data; const slides = await get("slide"); slideCount = slides.length; assert.equal((h.match(/class="slide( on)?"/g) || []).length, slideCount); assert.match(h, /data-seconds="2"/);
    await A("items/order", { as: "editor", method: "POST", body: { kind: "slide", ids: slides.map(s => s.id).reverse() } }); h = (await call("/")).data; assert.ok(h.indexOf(slides.at(-1).title) < h.lastIndexOf(slides[0].title)); await A("items/order", { as: "editor", method: "POST", body: { kind: "slide", ids: slides.map(s => s.id) } });
    await save("slide", slides[0], { status: "draft" }); assert.equal(((await call("/")).data.match(/class="slide( on)?"/g) || []).length, slideCount - 1); await save("slide", slides[0], { status: "published" });
    await save("slide", slides[1], { ends: "2020-01-01" }); assert.equal(((await call("/")).data.match(/class="slide( on)?"/g) || []).length, slideCount - 1, "dates are followed"); await save("slide", slides[1]);
    const bar = (await get("announcement"))[0]; await save("announcement", bar, { title: "Bar changed" }); assert.match((await call("/contact")).data, /Bar changed/); await save("announcement", bar, { status: "draft" }); assert.doesNotMatch((await call("/contact")).data, /class="ann"/); await save("announcement", bar);
    const pop = (await get("popup"))[0]; assert.match((await call("/")).data, /"first":3,"every":60/); await save("popup", pop, { data: { ...pop.data, first: 9, pages: "/projects*" } }); assert.match((await call("/projects")).data, /"first":9/); assert.match((await call("/")).data, /"popup":null/); await save("popup", pop); assert.match((await call("/privacypolicy")).data, /"popup":null/);
    const t = (await get("testimonial"))[0]; assert.equal((await save("testimonial", t, { status: "published" })).status, 400, "no consent"); assert.equal((await save("testimonial", t, { status: "published", data: { ...t.data, consent: true, consentNote: "Test", text: "Call 98290 11111" } })).status, 400, "no phone numbers"); assert.doesNotMatch((await call("/")).data, /What buyers say/);
    const f = await A("items", { as: "editor", method: "POST", body: { kind: "faq", title: "New question?", data: { a: "New answer.", where: ["home"] }, status: "published" } }); assert.equal(f.status, 200); assert.match((await call("/")).data, /New question\?/);
    const menu = (await get("menu")).find(x => x.title === "Career"); await save("menu", menu, { status: "draft" }); assert.doesNotMatch((await call("/")).data.split("</header>")[0], />Career</); await save("menu", menu);
});
test("custom code: owner only, checked, closed off, and never part of the website's own page", live, async () => {
    const page = (code, extra = {}) => ({ title: "Code test", slug: "code-test", template: "Information", data: { index: true, seoT: "Code test page", seoD: "d" }, sections: [{ k: "code", h: "", code: "", css: "", js: "", ...code }], ...extra });
    assert.equal((await A("pages", { as: "editor", method: "POST", body: page({ code: "<p>x</p>" }) })).status, 400, "editors cannot add code");
    for (const [bad, why] of [[{ code: "<div><p>x</div>" }, /closes before/], [{ code: "<script>1</script>" }, /JavaScript box/], [{ code: '<p onclick="x()">x</p>' }, /onclick/], [{ code: "</template><h1>x</h1>" }, /template/], [{ code: "<iframe src=x></iframe>" }, /not allowed/], [{ css: "p{color:red" }, /never closed/], [{ css: "@import url(https://x.test/a.css);" }, /@import/], [{ css: "</style><p>" }, /HTML tags/], [{ js: "document.cookie" }, /cookies/], [{ js: "</script><script>" }, /script/]]) {
        const r = await A("pages", { as: "owner", method: "POST", body: page(bad) }); assert.equal(r.status, 400, JSON.stringify(bad)); assert.match(r.data.missing.join(" "), why);
    }
    const r = await A("pages", { as: "owner", method: "POST", body: page({ code: '<p class="a">Shown</p><a href="https://example.test">Link</a>', css: ".a{color:#111}" }) }); assert.equal(r.status, 201); const id = r.data.uid;
    assert.equal((await A(`pages/${id}/publish`, { as: "owner", method: "POST" })).status, 200);
    let h = (await call("/code-test")).data; assert.match(h, /<template shadowrootmode="open">/); assert.match(h, /Shown/); assert.equal((await call(`/embed/page/${id}/0`)).status, 404, "no frame without a script");
    const p = (await A("pages/" + id, { as: "owner" })).data.page; p.sections[0].js = "document.body.dataset.ok = 1;"; assert.equal((await A("pages/" + id, { as: "owner", method: "PUT", body: p })).status, 200);
    h = (await call("/code-test")).data; assert.doesNotMatch(h, /dataset\.ok/); assert.match(h, /sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"/); assert.doesNotMatch(h, /allow-same-origin/);
    const e = await call(`/embed/page/${id}/0`), csp = e.headers.get("content-security-policy"); assert.equal(e.status, 200); assert.match(csp, /^sandbox allow-scripts/); assert.match(csp, /default-src 'none'/); assert.doesNotMatch(csp, /allow-same-origin|connect-src/); assert.match(e.data, /dataset\.ok/);
    p.title = "Changed by the editor"; assert.equal((await A("pages/" + id, { as: "editor", method: "PUT", body: p })).status, 200, "editors may change the rest of the page"); p.sections[0].js = "1"; assert.equal((await A("pages/" + id, { as: "editor", method: "PUT", body: p })).status, 400);
    await A(`pages/${id}/unpublish`, { as: "owner", method: "POST" }); assert.equal((await call(`/embed/page/${id}/0`)).status, 404, "drafts are closed"); assert.equal((await call(`/embed/page/${id}/0?preview=1`)).status, 404); assert.equal((await call(`/embed/page/${id}/0?preview=1`, { as: "editor" })).status, 200);
});
test("pages can be scheduled, and a client cannot set the time by itself", live, async () => {
    const body = { title: "Later page", slug: "later-page", template: "Information", sections: [{ k: "text", h: "Soon", html: '<p class="ta-center">Hi <s>old</s><script>x</script></p>' }], data: { index: true, seoT: "Later", seoD: "d", scheduledFor: "2020-01-01T00:00:00.000Z" } };
    const id = (await A("pages", { as: "editor", method: "POST", body })).data.uid; assert.equal((await call("/later-page")).status, 404);
    assert.equal((await A(`pages/${id}/schedule`, { as: "editor", method: "POST", body: { at: "2020-01-01" } })).status, 400);
    assert.equal((await A(`pages/${id}/schedule`, { as: "editor", method: "POST", body: { at: new Date(Date.now() + 1500).toISOString() } })).status, 200); assert.equal((await call("/later-page")).status, 404);
    await new Promise(r => setTimeout(r, 1900)); const r = await call("/later-page"); assert.equal(r.status, 200); assert.match(r.data, /<p class="ta-center">Hi <s>old<\/s><\/p>/); assert.match((await call("/sitemap.xml")).data, /later-page/);
    await A(`pages/${id}/unpublish`, { as: "editor", method: "POST" }); assert.equal((await call("/later-page")).status, 404);
});
test("new content: questions, legal pages, articles and links between pages", live, async () => {
    const f = (await call("/faqs")).data; assert.equal((f.match(/<details>/g) || []).length >= 15, true); assert.match(f, /"@type":"FAQPage"/); const home = (await call("/")).data; assert.doesNotMatch(home, /"FAQPage"/, "one place for this markup"); assert.match(home, /"VideoObject"/);
    for (const p of ["/terms", "/disclaimer"]) assert.match((await call(p)).data, /<h1>/); assert.match(home, /href="\/disclaimer"/); assert.match(home, /href="\/terms"/);
    const list = (await call("/blog")).data, slug = /href="(\/blog\/[a-z0-9-]+)"/.exec(list)[1], post = (await call(slug)).data; assert.match(post, /"BlogPosting"/); assert.match(post, /Continue exploring real estate insights/); assert.equal((post.split("Continue exploring")[1].match(/class="card post"/g) || []).length, 3);
    const old = (await A("posts", { as: "editor", method: "POST", body: { title: "Plain old article", content: "Plain old article\n\nIntro text here.\n\n1. Location\n\nConsider:\n\nDistance from schools\n\nRoads and highways\n\nPlaces nearby\n\nA closing line.", category: "Not a category", excerpt: "Short.", image: "/images/heritage/1.webp", date: "2026-12-01", data: { alt: "Gate" } } })).data.uid; await A(`posts/${old}/publish`, { as: "editor", method: "POST" });
    const plain = (await call("/blog/plain-old-article")).data; assert.doesNotMatch(plain, /category="/); await A(`posts/${old}/archive`, { as: "editor", method: "POST" });
    assert.match(list, /min read/); const seen = new Set(), todo = ["/"]; while (todo.length) { const u = todo.pop(); if (seen.has(u)) continue; seen.add(u); const r = await call(u); assert.equal(r.status, 200, "broken or redirected link: " + u); for (const m of r.data.matchAll(/<a [^>]*href="(\/[^"#?]*)/g)) if (!/^\/(admin|files|media)/.test(m[1])) todo.push(m[1]); }
    const map = [...(await call("/sitemap.xml")).data.matchAll(/<loc>https:\/\/rajrealestate\.co([^<]+)/g)].map(m => m[1]); assert.deepEqual(map.filter(u => !seen.has(u) && !/later|code-test|chaksu-plots/.test(u)), [], "every page in the sitemap is linked from the website");
    const titles = {}; for (const u of map) { const h = (await call(u)).data, t = /<title>([^<]+)/.exec(h)[1], d = /name="description" content="([^"]*)"/.exec(h)[1]; assert.ok(!titles[t], `same title: ${u} and ${titles[t]}`); titles[t] = u; assert.ok(d.length > 30 || /^\/(about|chaksu-plots)$/.test(u), "description: " + u); assert.equal((h.match(/<h1[ >]/g) || []).length, 1, "one h1: " + u); assert.match(h, new RegExp(`rel="canonical" href="https://rajrealestate.co${u}"`)); for (const m of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(m[1]); for (const m of h.matchAll(/<img [^>]*src="\/[^>]*>/g)) { assert.match(m[0], / alt="/); assert.match(m[0], / width="/, u + m[0]); } }
    assert.doesNotMatch([...seen].join(" "), /greenova|dholera/); for (const c of ["mumbai", "ahmedabad"]) assert.notEqual((await call("/projects/" + c)).status, 200);
});
test("media: real image and PDF uploads, wrong files refused, in-use files protected", live, async () => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"), up = (buf, name, type, path = "media") => { const f = new FormData(); f.set("file", new Blob([buf], { type }), name); return A(path, { as: "editor", method: "POST", body: f }); };
    let r = await up(png, "gate photo.png", "image/png"); assert.equal(r.status, 201, JSON.stringify(r.data)); const m = r.data.media; const g = await call(m.path, { raw: true }); assert.equal(g.status, 200); assert.equal(g.headers.get("content-type"), "image/png"); assert.ok(g.data.equals(png));
    const pdf = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(2_400_000, 65)]); r = await up(pdf, "brochure.pdf", "application/pdf"); assert.equal(r.status, 201); const back = await call(r.data.media.path, { raw: true }); assert.ok(back.data.equals(pdf), "a 2.4 MB PDF comes back byte for byte");
    assert.equal((await up(Buffer.from("<svg onload=alert(1)>"), "x.svg", "image/svg+xml")).status, 415); assert.equal((await up(Buffer.from("<html>"), "x.png", "image/png")).status, 415, "checked by content, not name"); assert.equal((await up(Buffer.concat([png, Buffer.alloc(5_300_000)]), "big.png", "image/png")).status, 413);
    await A("media/" + m.id, { as: "editor", method: "PUT", body: { alt: "Gate", caption: "", project: "" } }); const f = await A("items", { as: "editor", method: "POST", body: { kind: "slide", title: "Uses it", data: { img: m.path }, status: "draft" } }); assert.equal((await A("media/" + m.id, { as: "editor", method: "DELETE" })).status, 409); await A("items/" + f.data.id, { as: "editor", method: "PUT", body: { kind: "slide", title: "Uses it", data: { img: "" }, status: "archived" } }); assert.equal((await A("media/" + m.id, { as: "editor", method: "DELETE" })).status, 200); assert.equal((await call(m.path)).status, 404);
});
test("settings and categories reach the website; bad values are refused", live, async () => {
    const put = b => A("settings", { as: "owner", method: "PUT", body: b }); assert.equal((await put({ heroSeconds: "1" })).status, 400); assert.equal((await put({ instagram: "javascript:alert(1)" })).status, 400);
    assert.equal((await put({ heroSeconds: "4", agentReraLabel: "Rajasthan RERA agent registration", agentReraNumber: "RAJ/A/TEST/1" })).status, 200); const h = (await call("/")).data; assert.match(h, /data-seconds="4"/); assert.match(h, /Rajasthan RERA agent registration: RAJ\/A\/TEST\/1/); await put({ heroSeconds: "2", agentReraNumber: "" }); assert.doesNotMatch((await call("/")).data, /agent registration/);
    assert.equal((await A("categories", { as: "editor", method: "PUT", body: { kind: "project", name: "Udaipur" } })).status, 200); assert.equal((await call("/projects/udaipur")).status, 404, "empty city stays hidden"); assert.equal((await A("categories/project/jaipur", { as: "editor", method: "DELETE" })).status, 409); assert.equal((await A("categories/project/udaipur", { as: "editor", method: "DELETE" })).status, 200);
});
test("SEO on every public page: one title, description, canonical and H1; no old claims", live, async () => {
    const urls = [...(await call("/sitemap.xml")).data.matchAll(/<loc>https:\/\/rajrealestate\.co([^<]*)/g)].map(m => m[1]), titles = new Set();
    assert.ok(urls.length >= 30); assert.match((await call("/robots.txt")).data, /Sitemap: https:\/\/rajrealestate\.co\/sitemap\.xml/);
    for (const u of urls) { const r = await call(u), h = r.data, one = re => (h.match(re) || []).length; assert.equal(r.status, 200, u); assert.equal(one(/<title>[^<]{5,}/g), 1, u); assert.equal(one(/<link rel="canonical"/g), 1, u); assert.ok(one(/<h1[ >]/g) === 1, u + " h1 " + one(/<h1[ >]/g)); const t = /<title>([^<]*)/.exec(h)[1]; assert.ok(!titles.has(t), "duplicate title " + t); titles.add(t); assert.match(h, new RegExp(`canonical" href="https://rajrealestate.co${u.replace(/[/]/g, "\\/")}"`), u); assert.doesNotMatch(h.replace(/<script[\s\S]*?<\/script>/g, ""), /undefined|\[object|\bNaN\b|(?<!(?:no|not|never|or)\s)(?:guaranteed|assured|high)\s+(?:returns?|profits?|appreciation|income)|lorem/i, u); for (const s of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(s[1]); for (const i of h.matchAll(/<img [^>]*>/g)) assert.match(i[0], / alt="/, u); }
});
test("every internal link and picture on the public pages exists", live, async () => {
    const seen = new Set(["/"]), queue = ["/"], bad = [], files = new Set();
    while (queue.length) { const u = queue.shift(), r = await call(u); if (r.status !== 200) { bad.push(`${u} ${r.status}`); continue; } if (typeof r.data !== "string" || !/<html/.test(r.data)) continue; for (const m of r.data.matchAll(/ (?:href|src)="(\/[^"#?]*)/g)) { const l = m[1]; if (/\.\w+$/.test(l)) files.add(l); else if (!seen.has(l) && !l.startsWith("/admin")) { seen.add(l); queue.push(l); } } for (const m of r.data.matchAll(/srcset="([^"]+)"/g)) m[1].split(",").forEach(x => files.add(x.trim().split(" ")[0])); }
    for (const f of files) if (f.startsWith("/")) { const r = await call(f, { raw: true }); if (r.status !== 200 || /html/.test(r.headers.get("content-type"))) bad.push(`${f} ${r.status}`); }
    assert.deepEqual(bad, []);
});
test("career applications reach the owner only; odd addresses are handled", live, async () => {
    assert.equal((await call("/api/career", { method: "POST", body: { name: "" } })).status, 400);
    const r = await call("/api/career", { method: "POST", body: { name: "Ravi Test", phone: "9829055555", email: "ravi@example.test", address: "Jaipur", qualification: "BA", experience: "Fresher", appliedPosition: "Sales Executive", resumeUrl: "", coverLetter: "" } }); assert.ok(r.status < 300, JSON.stringify(r.data));
    const a = (await A("careers", { as: "owner" })).data.applications; assert.equal(a.length, 1); assert.equal((await A("careers/" + a[0].id, { as: "owner", method: "PATCH", body: { status: "contacted", notes: "Called" } })).status, 200);
    for (const p of ["/%E0%A4%A", "/projects/..%2f..%2fwrangler.jsonc", "/wrangler.jsonc", "/package.json", "/.env", "/projects/%3Cscript%3E", "/media/x/y.png", "/functions/_shared/cms.js"]) assert.ok([400, 404].includes((await call(p)).status), p);
    const x = await call("/projects?q=%22%3E%3Cscript%3Ealert(1)%3C/script%3E"); assert.doesNotMatch(x.data, /<script>alert/);
    assert.equal((await call("/About?utm_source=z")).headers.get("location"), "/about?utm_source=z");
    for (const h of ["x-content-type-options", "referrer-policy", "content-security-policy", "x-frame-options"]) assert.ok((await call("/")).headers.get(h), h);
});
test("access can be taken away at once, and login attempts are limited", live, async () => {
    const u = (await A("users", { as: "owner" })).data.users.find(x => x.email === "editor@example.test"); await A("users/" + u.id, { as: "owner", method: "PATCH", body: { active: false } }); assert.equal((await A("posts", { as: "editor" })).status, 401);
    assert.equal((await call("/api/cms/auth/logout", { as: "sales", method: "POST" })).status < 300, true); assert.equal((await A("leads", { as: "sales" })).status, 401);
    let last; for (let i = 0; i < 12; i += 1) last = (await call("/api/cms/auth/login", { method: "POST", body: { email: "a@b.co", password: "wrong-password" }, headers: { "CF-Connecting-IP": "192.0.2.77" } })).status; assert.equal(last, 429);
});

test("A brochure is given only after the enquiry is saved", live, async () => {
    const ask = extra => call("/api/inquiry", { method: "POST", headers: { "cf-connecting-ip": "10.77.0.1" }, body: { v: 2, brochure: true, projectSlug: "riyasat-montera", name: "Asha Verma", phone: "9811177001", message: "Plot sizes?", sourcePage: "/", submitKey: "brochure-test-key-0001", ...extra } });
    assert.match((await call("/")).data, /data-brochure="riyasat-montera"/); assert.equal((await call("/vault/keys.json")).status, 404);
    assert.equal((await ask({ phone: "12345" })).status, 400); assert.equal((await ask({ message: "" })).status, 400); assert.equal((await ask({ projectSlug: "happy-greenova-city" })).status, 400, "a project on hold gives no brochure");
    const r = await ask(); assert.equal(r.status, 201); assert.equal(r.data.download.file, "Riyasat-Montera-Brochure.pdf");
    const lead = (await A("leads/" + r.data.inquiry.id, { as: "owner" })).data.lead; assert.equal(lead.brochure_file, "Riyasat-Montera-Brochure.pdf"); assert.equal(lead.source_form, "Website - Brochure Download"); assert.equal(lead.lead_stage, "new"); assert.equal(lead.project_name, "Riyasat Montera");
    const again = await ask(); assert.equal(again.data.repeat, true); assert.equal(again.data.inquiry.id, r.data.inquiry.id);
    if (process.env.BROCHURE_FILES) { const f = await call(r.data.download.url, { raw: true }); assert.equal(f.status, 200); assert.equal(f.data.subarray(0, 5).toString(), "%PDF-"); }
});
