// Public website behaviour: menu, homepage pictures, plot tool, gallery, popup, forms and measurement.
(() => {
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const cfg = JSON.parse($("#cfg").textContent), dlg = $("#dlg"), zoom = $("#zoom");
const store = (kind, key, value) => { try { if (value === undefined) return kind.getItem(key); kind.setItem(key, value); } catch { return null; } };
const local = (() => { try { return localStorage; } catch { return null; } })(), session = (() => { try { return sessionStorage; } catch { return null; } })();
// Analytics gets each event once through gtag. Without gtag it goes to the data layer for Tag Manager.
const track = (event, data = {}) => { if (window.gtag) window.gtag("event", event, data); else (window.dataLayer = window.dataLayer || []).push({ event, ...data }); };

/* where the visitor first came from, kept until an enquiry is sent */
let first; try { first = JSON.parse(store(local, "rre_first")); } catch { /* start again */ }
const q = new URLSearchParams(location.search), utm = Object.fromEntries(["source", "medium", "campaign", "term", "content"].map(k => [k, (q.get("utm_" + k) || "").slice(0, 200)]));
const click = ["gclid", "fbclid", "gbraid", "wbraid", "msclkid"].map(k => q.get(k) && k + ":" + q.get(k)).find(Boolean) || "";
if (!first || !first.at || Date.now() - Date.parse(first.at) > 90 * 864e5 || (!first.utm?.source && !first.click && (utm.source || click))) {
    const outside = document.referrer && new URL(document.referrer).host !== location.host ? document.referrer.split("?")[0].slice(0, 300) : "";
    first = { at: first?.at || new Date().toISOString(), page: (location.pathname + location.search).slice(0, 300), ref: outside, utm, click: click.slice(0, 300) };
    store(local, "rre_first", JSON.stringify(first));
}

/* menu */
const small = matchMedia("(max-width:1080px)"), nav = $("nav.main"), burger = $("[data-menu]"), mega = $("#mega"), mb = $("[data-mega]");
const openMenu = on => { nav.classList.toggle("open", on); burger.setAttribute("aria-expanded", on); document.documentElement.classList.toggle("menu-open", on); };
const openMega = on => { if (!mega) return; mega.hidden = !on; mb.setAttribute("aria-expanded", on); };
small.addEventListener("change", () => { openMenu(false); openMega(false); });
// "Book a site visit" and "Enquire" buttons lead to the form on the page, or to the contact page when there is none.
const goAsk = want => { const box = $("#enquire"); if (!box) { location.href = "/contact" + (want ? "?want=" + want : ""); return; } openMenu(false); openMega(false); const r = want && $(`input[name=want][value=${want}]`, box); if (r) r.checked = true; ($("form", box) || box).scrollIntoView({ block: "center" }); $("input[name=name]", box)?.focus({ preventScroll: true }); };
document.addEventListener("click", e => {
    const t = e.target;
    if (t.closest("[data-menu]")) { openMenu(!nav.classList.contains("open")); return; }
    if (t.closest("[data-mega]")) { openMega(mega.hidden); return; }
    const g = t.closest("[data-group]"); if (g) { const on = g.getAttribute("aria-expanded") !== "true"; $$("[data-group]").forEach(x => x.setAttribute("aria-expanded", x === g && on)); return; }
    if (t.closest("nav.main a")) { openMenu(false); openMega(false); }
    else if (mega && !mega.hidden && !small.matches && !t.closest(".mega")) openMega(false);
    const ask = t.closest("[data-ask]"); if (ask) { e.preventDefault(); goAsk(ask.dataset.ask); return; }
    const step = t.closest("[data-rail]"); if (step) { const r = $(".rail", step.closest(".railbox")); r.scrollBy({ left: Number(step.dataset.rail) * (r.firstElementChild.offsetWidth + 26), behavior: "smooth" }); return; }
    if (t.closest("[data-close]")) { t.closest("dialog").close(); return; }
    if (t === dlg || t === zoom) { t.close(); return; }
    const z = t.closest("[data-zoom]");
    if (z) { const img = document.createElement("img"); img.src = z.dataset.zoom; img.alt = $("img", z).alt; $(".in", zoom).innerHTML = `<div class="dtop"><span></span><button class="x" data-close aria-label="Close">×</button></div><div class="scr${z.dataset.wide ? " wide" : ""}"></div>`; $(".scr", zoom).append(img); zoom.showModal(); return; }
    const y = t.closest("button[data-yt]");
    if (y) { const f = document.createElement("iframe"); f.className = "ytbox"; f.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(y.dataset.yt)}?autoplay=1&rel=0`; f.title = (y.getAttribute("aria-label") || "Video").replace(/^Play video: ?/, ""); f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen"; f.allowFullscreen = true; f.referrerPolicy = "strict-origin-when-cross-origin"; y.replaceWith(f); f.focus(); track("video_play", { video_id: y.dataset.yt }); return; }
    const p = t.closest("[data-plot]"); if (p) { drawPlot(p); return; }
    const b = t.closest("[data-brochure]"); if (b) { askBrochure(b); return; }
    const link = t.closest("a[href]");
    if (link?.href.startsWith("tel:")) { track("phone_click", { project: cfg.projectName }); window.fbq?.("track", "Contact"); }
    if (link && /^https:\/\/wa\.me\//.test(link.href)) { track("whatsapp_click", { project: cfg.projectName }); window.fbq?.("track", "Contact"); }
});
document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    if (mega && !mega.hidden) { openMega(false); mb.focus(); } else if (nav.classList.contains("open")) { openMenu(false); burger.focus(); }
});
document.addEventListener("focusin", e => { if (mega && !mega.hidden && !small.matches && !e.target.closest(".hasmega")) openMega(false); });
if (new URLSearchParams(location.search).get("want") === "visit") { const r = $("#enquire input[name=want][value=visit]"); if (r) r.checked = true; }

/* homepage pictures: they change by themselves, wait while someone looks or swipes, and stop after two rounds */
const pics = $(".hero .slides"), hold = $$(".hero .slide");
if (hold.length > 1) {
    let i = 0, left = hold.length * 2 - 1, paused = false, x0 = null;
    const show = n => { i = (n + hold.length) % hold.length; hold.forEach((s, k) => { s.classList.toggle("on", k === i); if (k === i) s.removeAttribute("aria-hidden"); else s.setAttribute("aria-hidden", "true"); const a = $("a", s); if (a) a.tabIndex = k === i ? 0 : -1; const next = $("img", s); if (k === (i + 1) % hold.length) next.loading = "eager"; }); };
    show(0);
    if (!matchMedia("(prefers-reduced-motion:reduce)").matches) { const timer = setInterval(() => { if (paused || document.hidden || dlg.open || zoom.open) return; if (!left) { clearInterval(timer); return; } left -= 1; show(i + 1); }, Number($(".hero").dataset.seconds) * 1000); }
    pics.addEventListener("mouseenter", () => { paused = true; }); pics.addEventListener("mouseleave", () => { paused = false; });
    pics.addEventListener("focusin", () => { paused = true; }); pics.addEventListener("focusout", () => { paused = false; });
    pics.addEventListener("touchstart", e => { x0 = e.touches[0].clientX; }, { passive: true });
    pics.addEventListener("touchend", e => { if (x0 === null) return; const d = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(d) > 45) { left = 0; show(i + (d < 0 ? 1 : -1)); } }, { passive: true });
}

/* rows of videos that slide when they do not fit */
$$(".railbox").forEach(b => { const r = $(".rail", b), n = $(".railnav", b), [back, on] = $$("button", n); const check = () => { const more = r.scrollWidth - r.clientWidth; n.hidden = more < 8; back.disabled = r.scrollLeft < 8; on.disabled = r.scrollLeft > more - 8; }; r.addEventListener("scroll", check, { passive: true }); new ResizeObserver(check).observe(r); });
// YouTube has no large cover for a few videos and sends a tiny grey one instead.
$$(".film img").forEach(m => { const c = () => { if (m.naturalWidth === 120 && /maxresdefault/.test(m.src)) m.src = m.src.replace("maxresdefault", "hqdefault"); }; m.complete ? c() : m.addEventListener("load", c); });
// Upright pictures keep the top in view, where the face or roof is.
$$(".ph img,.reading>.lead img").forEach(m => { const c = () => m.classList.toggle("tall", m.naturalHeight > m.naturalWidth); m.complete ? c() : m.addEventListener("load", c); });
// Embedded code reports its own height and nothing else.
addEventListener("message", e => { const h = Number(e.data?.embedHeight), f = h > 0 && $$("iframe[data-embed]").find(x => x.contentWindow === e.source); if (f) f.style.height = Math.min(4000, Math.max(40, h)) + "px"; });
// The contact bar steps aside while the main form is on screen.
const askBox = $("#enquire .form"); if (askBox) new IntersectionObserver(l => document.body.classList.toggle("near-ask", l.at(-1).isIntersecting), { threshold: .25 }).observe(askBox);

/* plot to scale */
function drawPlot(b) {
    const [w, d, yards, ft, name] = JSON.parse(b.dataset.plot), box = $("#plotbox"), k = Math.min(19, 400 / d, 290 / w), x = 310 - w * k / 2, t = 46, pw = w * k, ph = d * k, f = v => Math.round(v).toLocaleString("en-IN"), m = w * d, s = pw < 130 ? 14 : 17, [fw, fd] = ft.replace(" ft", "").split(" × ");
    $$("[data-plot]").forEach(o => o.setAttribute("aria-pressed", o === b));
    box.innerHTML = `<svg viewBox="${innerWidth < 600 ? "125 0 370" : "0 0 640"} ${Math.round(t + ph + 58)}" role="img"><title></title><g font-family="Hanken Grotesk,sans-serif" font-size="17" fill="#1d1c1a"><rect x="${x - pw - 6}" y="${t}" width="${pw}" height="${ph}" fill="#faf7f1" stroke="#a39b8c" stroke-dasharray="6 6"/><rect x="${x + pw + 6}" y="${t}" width="${pw}" height="${ph}" fill="#faf7f1" stroke="#a39b8c" stroke-dasharray="6 6"/><rect x="${x}" y="${t}" width="${pw}" height="${ph}" fill="#fff" stroke="#1d1c1a" stroke-width="3"/><text x="${x + pw / 2}" y="${t - 16}" text-anchor="middle">${fw} ft wide</text><text transform="translate(${x - 15} ${t + ph / 2}) rotate(-90)" text-anchor="middle">${fd} ft deep</text><g text-anchor="middle"><text x="${x + pw / 2}" y="${t + ph * .3}" font-family="Marcellus,serif" font-size="${Math.min(36, Math.floor(pw / 6))}">${Number(yards)} sq yd</text><text x="${x + pw / 2}" y="${t + ph * .3 + 28}" font-size="${s}">${f(m * 10.7639)} sq ft</text><text x="${x + pw / 2}" y="${t + ph * .3 + 52}" font-size="${s}">${f(m)} sq m</text></g><g transform="translate(${x + pw / 2 - .9 * k} ${t + ph - 4.4 * k - 10})"><rect width="${1.8 * k}" height="${4.4 * k}" rx="${k * .45}" fill="#35322e"/><rect x="${k * .25}" y="${k}" width="${1.3 * k}" height="${k * .7}" rx="3" fill="#efe8db"/><rect x="${k * .25}" y="${3.1 * k}" width="${1.3 * k}" height="${k * .5}" rx="3" fill="#efe8db"/></g><rect y="${t + ph + 9}" width="640" height="40" fill="#efe8db"/><text x="320" y="${t + ph + 35}" text-anchor="middle" font-size="15">Road in front of the plot</text></g></svg>`;
    $("title", box).textContent = `${name ? name + ": " : ""}Plot of ${fw} by ${fd} feet, ${yards} square yards, drawn to scale with a car on it`;
}
const chosen = $('[data-plot][aria-pressed="true"]'); if (chosen) drawPlot(chosen);

/* Turnstile, only when it has been set up */
let ts; const turnstile = () => ts ||= new Promise((ok, no) => { const s = document.createElement("script"); s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"; s.onload = ok; s.onerror = no; document.head.append(s); });
async function guard(form) { const box = $("[data-turnstile]", form); if (!box || box.dataset.ready || !cfg.sitekey) return; box.dataset.ready = "1"; try { await turnstile(); window.turnstile.ready(() => { form.widget = window.turnstile.render(box, { sitekey: cfg.sitekey, theme: "light" }); }); } catch { delete box.dataset.ready; } }

/* forms */
const key = () => crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, "0")).join("");
const tidy = form => { $$(".err", form).forEach(x => x.remove()); $$("[aria-invalid]", form).forEach(x => { x.removeAttribute("aria-invalid"); x.removeAttribute("aria-describedby"); }); $("[data-msg]", form)?.replaceChildren(); };
// A problem with one field is written under that field. Anything else is written under the button.
const say = (form, text, bad, field) => {
    tidy(form); const p = document.createElement("p"); p.textContent = text;
    if (!field) { p.className = bad ? "msg bad" : "msg"; $("[data-msg]", form).append(p); return; }
    p.className = "err"; p.id = "err-" + (field.id || field.name); field.setAttribute("aria-invalid", "true"); field.setAttribute("aria-describedby", p.id);
    const row = field.closest(".tel,.consent") || field; row.after(p); field.focus();
};
document.addEventListener("input", e => { if (e.target.getAttribute?.("aria-invalid")) tidy(e.target.form); });
document.addEventListener("focusin", e => {
    const f = e.target.closest?.("form[data-enquiry],form[data-career]"); document.body.classList.toggle("typing", Boolean(f || e.target.closest?.(".finder,.bar")));
    if (f?.dataset.enquiry) { guard(f); if (!f.started) { f.started = true; track("enquiry_start", { form: f.dataset.enquiry, project: cfg.projectName }); } }
});
document.addEventListener("focusout", () => document.body.classList.remove("typing"));
document.addEventListener("submit", async e => {
    const form = e.target; if (!form.matches("[data-enquiry],[data-career]")) return;
    e.preventDefault(); if (form.busy) return;
    const v = n => form.elements[n]?.value.trim() || "", button = $("button.btn", form), visit = v("want") === "visit";
    let url = "/api/career", body;
    if (form.matches("[data-career]")) {
        const names = ["name", "phone", "email", "address", "qualification", "experience", "appliedPosition", "resumeUrl", "coverLetter"], empty = names.slice(0, 7).find(n => !v(n));
        if (empty) return say(form, "Please fill in this field.", true, form.elements[empty]);
        body = Object.fromEntries(names.map(n => [n, v(n)]));
    } else {
        url = "/api/inquiry"; const raw = v("phone"), cc = v("countryCode"), n = raw.replace(/\D/g, "");
        if (!v("name")) return say(form, "Enter your name so we know who to ask for.", true, form.elements.name);
        if (!/^\+?[\d\s().-]+$/.test(raw) || (cc === "+91" && !raw.startsWith("+") ? !/^0?[6-9]\d{9}$/.test(n) : n.length < 6 || n.length > 15)) return say(form, cc === "+91" ? "Enter a 10-digit Indian mobile number, or choose another country code." : "Enter a phone number we can call.", true, form.elements.phone);
        if (v("email") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v("email"))) return say(form, "Check the email address.", true, form.elements.email);
        if (!form.elements.consent.checked) return say(form, "Tick the box so we may contact you.", true, form.elements.consent);
        const token = form.widget !== undefined ? window.turnstile?.getResponse(form.widget) : "";
        if (cfg.sitekey && form.widget !== undefined && !token) return say(form, "The security check is still running. Try again in a few seconds.", true);
        form.key ||= key(); const interest = v("interest");
        body = { v: 2, name: v("name"), phone: raw, countryCode: cc, email: v("email"), message: [visit && "Would like a site visit.", v("message")].filter(Boolean).join(" "), budget: v("budget"), projectSlug: v("projectSlug") || (interest[0] === "@" ? "" : interest), location: interest[0] === "@" ? interest.slice(1) : "", sourceForm: form.dataset.enquiry + (visit ? " (site visit)" : ""), sourcePage: location.pathname, landingPage: first.page, referrer: first.ref, utm: first.utm, clickId: first.click, firstVisitAt: first.at, consent: true, consentText: cfg.consent, submitKey: form.key, turnstile: token, website: v("website") };
    }
    form.busy = true; button.disabled = true; const label = button.textContent; button.textContent = "Sending…";
    try {
        const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), data = await r.json().catch(() => ({}));
        if (!r.ok || !data.success) throw Object.assign(new Error(data.error || "We could not save this. Please try again, or call us."), { known: true });
        const done = document.createElement("div"); done.className = "full"; done.innerHTML = '<p class="msg" tabindex="-1"></p>'; done.firstChild.textContent = body.appliedPosition ? "Thank you. We have your application and will contact you if there is a match." : visit ? "Thank you. We will call you to agree a day for your site visit." : "Thank you. We have your number and will call you back.";
        form.replaceChildren(done); done.firstChild.focus();
        if (!body.appliedPosition) { sent = true; store(session, "rre_sent", "1"); if (data.inquiry?.id && !data.repeat) { track("enquiry_submit", { form: body.sourceForm, project: cfg.projectName || body.projectSlug }); track("generate_lead", { form: body.sourceForm }); if (visit) track("site_visit_request", { project: cfg.projectName || body.projectSlug }); window.fbq?.("track", "Lead", {}, { eventID: form.key }); } }
        else track("career_submit");
    } catch (error) {
        say(form, error.known ? error.message : "We could not reach the website. Check your connection and try again, or call us.", true);
        if (form.widget !== undefined) window.turnstile?.reset(form.widget);
        button.disabled = false; button.textContent = label;
    } finally { form.busy = false; }
});

let sent = store(session, "rre_sent") === "1";

/* brochures: the form opens first, and the file is offered only after the server has saved the enquiry */
function askBrochure(b) {
    const about = { project_id: b.dataset.brochure, project: b.dataset.name, brochure: b.dataset.file }, inside = $(".in", dlg);
    track("brochure_cta_click", about);
    inside.replaceChildren($("#brochure").content.cloneNode(true)); $("[data-for]", inside).textContent = about.project;
    const form = $("form", inside); form.about = about; form.key = key();
    form.elements.name.value = store(session, "rre_name") || ""; form.elements.phone.value = store(session, "rre_phone") || "";
    dlg.showModal(); (form.elements.name.value ? form.elements.message : form.elements.name).focus(); track("brochure_form_open", about); guard(form);
}
document.addEventListener("submit", async e => {
    const form = e.target; if (!form.matches("[data-brochure-form]")) return;
    e.preventDefault(); if (form.busy) return;
    const v = n => form.elements[n].value.trim(), button = $("button.btn", form), about = form.about, phone = v("phone").replace(/[\s().-]/g, "");
    if (!/\p{L}.*\p{L}/u.test(v("name")) || /[\d<>@{}[\]\\/]/.test(v("name"))) return say(form, "Enter your full name.", true, form.elements.name);
    if (!/^(?:\+?91|0)?[6-9]\d{9}$/.test(phone)) return say(form, "Enter a 10-digit Indian mobile number.", true, form.elements.phone);
    if (!/[\p{L}\p{N}]/u.test(v("message"))) return say(form, "Tell us what you would like to know.", true, form.elements.message);
    const token = form.widget !== undefined ? window.turnstile?.getResponse(form.widget) : "";
    if (cfg.sitekey && form.widget !== undefined && !token) return say(form, "The security check is still running. Try again in a few seconds.", true);
    tidy(form); form.busy = true; button.disabled = true; button.classList.add("loading"); const label = button.textContent; button.textContent = "Saving your enquiry";
    if (!form.counted) { form.counted = true; track("brochure_form_submit", about); }
    let data;
    try {
        const r = await fetch("/api/inquiry", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ v: 2, brochure: true, projectSlug: about.project_id, name: v("name"), phone: v("phone"), message: v("message"), sourcePage: (location.origin + location.pathname).slice(0, 300), landingPage: first.page, referrer: first.ref, utm: first.utm, clickId: first.click, firstVisitAt: first.at, submitKey: form.key, turnstile: token, website: v("website") }) });
        data = await r.json().catch(() => ({}));
        if (!r.ok || !data.success || !data.inquiry?.id) throw Object.assign(new Error(data.error || "We could not save this. Please try again, or call us."), { known: true });
    } catch (error) {
        say(form, error.known ? error.message : "We could not reach the website. Check your connection and try again, or call us.", true);
        if (form.widget !== undefined) window.turnstile?.reset(form.widget);
        form.busy = false; button.disabled = false; button.classList.remove("loading"); button.textContent = label; return;
    }
    sent = true; store(session, "rre_sent", "1"); store(session, "rre_name", v("name")); store(session, "rre_phone", v("phone"));
    if (!data.repeat) { track("brochure_lead_success", about); track("generate_lead", { form: "Website - Brochure Download", project: about.project }); window.fbq?.("track", "Lead", {}, { eventID: form.key }); }
    deliver(form, data.download, about);
});
// The link is tested before it is used, so a problem is explained here and not on a blank page.
async function deliver(form, pass, about) {
    const box = document.createElement("div"); box.className = "bro-done"; box.innerHTML = '<p class="msg" tabindex="-1"></p>'; const line = box.firstChild;
    const show = (text, bad) => { line.textContent = text; line.classList.toggle("bad", Boolean(bad)); };
    const holder = form.parentNode; form.replaceWith(box); show("Your enquiry is saved. Preparing the brochure."); line.focus();
    const ok = pass?.url && await fetch(pass.url, { method: "HEAD" }).then(r => r.ok && /pdf/.test(r.headers.get("content-type") || ""), () => false);
    if (!ok) {
        show("Your enquiry is saved, but the brochure could not be opened just now.", true);
        const again = document.createElement("button"); again.className = "btn wide"; again.type = "button"; again.textContent = "Try the download again"; box.append(again);
        again.addEventListener("click", () => { box.remove(); form.busy = false; const b = $("button.btn", form); b.disabled = false; b.classList.remove("loading"); b.innerHTML = "Submit &amp; Download Brochure"; holder.append(form); form.requestSubmit(); });
        return;
    }
    const link = document.createElement("a"); link.className = "btn wide"; link.href = pass.url; link.download = pass.file; link.textContent = "Download again"; box.append(link);
    show("Thank you. Your enquiry is saved and the brochure is downloading. We will call you back."); link.click();
    for (let i = 0; i < 12; i += 1) {
        await new Promise(r => setTimeout(r, 1500));
        const s = await fetch(pass.url + "&status=1").then(r => r.json(), () => ({}));
        if (s.delivered) { track("brochure_download_success", about); return; }
    }
}

/* popup: one timer per page, and the time already spent is carried to the next page */
if (cfg.popup && !sent && (cfg.popup.device === "all" || (cfg.popup.device === "phone") === matchMedia("(max-width:760px)").matches)) {
    const shownBefore = store(session, "rre_popped") === "1"; let secs = Number(store(session, "rre_secs")) || 0, due = shownBefore ? cfg.popup.every || Infinity : cfg.popup.first;
    const busy = () => dlg.open || zoom.open || document.activeElement?.closest?.("form") || document.activeElement?.tagName === "IFRAME" || $("nav.main.open") || $$("main form input:not([type=hidden]),main form textarea").some(i => i.closest("[data-enquiry],[data-career]") && (i.type === "radio" ? false : i.type === "checkbox" ? i.checked : i.value.trim())) || $("main form [data-msg] .msg:not(.bad)");
    setInterval(() => {
        if (document.hidden || sent || dlg.open) return;
        secs += 1; store(session, "rre_secs", String(secs)); if (secs < due || busy()) return;
        secs = 0; due = cfg.popup.every || Infinity; store(session, "rre_secs", "0"); store(session, "rre_popped", "1");
        const inside = $(".in", dlg); inside.replaceChildren($("#popup").content.cloneNode(true)); dlg.showModal(); $("[data-close]", dlg).focus(); track("popup_view");
    }, 1000);
}
if (cfg.project) { track("project_view", { project: cfg.projectName }); window.fbq?.("track", "ViewContent", { content_type: "product" }); }
$("[data-filter]")?.addEventListener("change", e => { if (e.target.tagName === "SELECT") e.currentTarget.requestSubmit(); });
})();
