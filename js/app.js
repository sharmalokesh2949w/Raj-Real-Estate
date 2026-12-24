// Public website behaviour: menu, slider, plot tool, gallery, popup, forms and measurement.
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
document.addEventListener("click", e => {
    const t = e.target, b = t.closest("[data-menu]");
    if (b) { b.setAttribute("aria-expanded", $("nav.main").classList.toggle("open")); return; }
    const mega = $("#mega"), mb = $("[data-mega]");
    if (t.closest("[data-mega]")) { mega.hidden = !mega.hidden; mb.setAttribute("aria-expanded", !mega.hidden); return; }
    if (mega && !mega.hidden && !t.closest(".mega")) { mega.hidden = true; mb.setAttribute("aria-expanded", false); }
    const ask = t.closest("[data-ask]");
    if (ask) { const box = $("#enquire"); e.preventDefault(); if (!box) { location.href = "/contact"; return; } $("nav.main").classList.remove("open"); $("[data-menu]")?.setAttribute("aria-expanded", false); box.scrollIntoView({ block: "center" }); $("input:not([type=hidden])", box)?.focus({ preventScroll: true }); return; }
    if (t.closest("[data-close]")) { t.closest("dialog").close(); return; }
    if (t === dlg || t === zoom) { t.close(); return; }
    const z = t.closest("[data-zoom]");
    if (z) { const img = document.createElement("img"); img.src = z.dataset.zoom; img.alt = $("img", z).alt; $(".in", zoom).innerHTML = `<div class="dtop"><span></span><button class="x" data-close aria-label="Close">×</button></div><div class="scr${z.dataset.wide ? " wide" : ""}"></div>`; $(".scr", zoom).append(img); zoom.showModal(); return; }
    const y = t.closest("button[data-yt]");
    if (y) { const f = document.createElement("iframe"); f.className = "ytbox"; f.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(y.dataset.yt)}?autoplay=1&rel=0`; f.title = (y.getAttribute("aria-label") || "Video").replace(/^Play video: ?/, ""); f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen"; f.allowFullscreen = true; f.referrerPolicy = "strict-origin-when-cross-origin"; y.replaceWith(f); f.focus(); track("video_play", { video_id: y.dataset.yt }); return; }
    const p = t.closest("[data-plot]"); if (p) { drawPlot(p); return; }
    const link = t.closest("a[href]");
    if (link?.href.startsWith("tel:")) { track("phone_click", { project: cfg.projectName }); window.fbq?.("trackCustom", "PhoneClick"); }
    if (link && /^https:\/\/wa\.me\//.test(link.href)) { track("whatsapp_click", { project: cfg.projectName }); window.fbq?.("trackCustom", "WhatsAppClick"); }
});
document.addEventListener("keydown", e => { const m = $("#mega"); if (e.key === "Escape" && m && !m.hidden) { m.hidden = true; $("[data-mega]").setAttribute("aria-expanded", false); $("[data-mega]").focus(); } });

/* slider */
const hero = $(".hero");
if (hero && $$(".slide").length > 1) {
    const slides = $$(".slide"), dots = $$(".dots button"), pause = $("[data-pause]"); let i = 0, on = !matchMedia("(prefers-reduced-motion:reduce)").matches, timer, x0 = 0;
    const label = () => { pause.textContent = on ? "Pause" : "Play"; };
    const show = n => { i = (n + slides.length) % slides.length; slides.forEach((s, k) => { s.classList.toggle("on", k === i); s.toggleAttribute("aria-hidden", k !== i); if (k !== i) s.setAttribute("aria-hidden", "true"); const a = $("a", s); if (a) a.tabIndex = k === i ? 0 : -1; }); dots.forEach((d, k) => d.setAttribute("aria-current", k === i)); };
    const start = () => { clearInterval(timer); timer = setInterval(() => { if (on && !document.hidden && !dlg.open && !zoom.open && !$(".slides:hover") && !$(".hero :focus-visible")) show(i + 1); }, Number(hero.dataset.seconds) * 1000); };
    const stop = n => { on = false; label(); show(n); };
    hero.addEventListener("click", e => { const b = e.target.closest("[data-slide]"); if (b) stop(b.dataset.slide === "prev" ? i - 1 : b.dataset.slide === "next" ? i + 1 : Number(b.dataset.slide)); if (e.target.closest("[data-pause]")) { on = !on; label(); start(); } });
    hero.addEventListener("touchstart", e => { x0 = e.target.closest(".slides") ? e.touches[0].clientX : 0; }, { passive: true });
    hero.addEventListener("touchend", e => { if (!x0) return; const d = e.changedTouches[0].clientX - x0; x0 = 0; if (Math.abs(d) > 45) stop(i + (d < 0 ? 1 : -1)); }, { passive: true });
    label(); start();
}

/* plot to scale */
function drawPlot(b) {
    const [w, d, yards, name] = JSON.parse(b.dataset.plot), box = $("#plotbox"), k = Math.min(19, 425 / d, 300 / w), x = 300 - w * k / 2, t = 50, pw = w * k, ph = d * k, f = v => Math.round(v).toLocaleString("en-IN"), m = w * d, s = pw < 130 ? 14 : 17;
    $$("[data-plot]").forEach(o => o.setAttribute("aria-pressed", o === b));
    box.innerHTML = `<svg viewBox="0 0 640 ${Math.round(t + ph + 60)}" role="img"><title></title><g font-family="Hanken Grotesk,sans-serif" font-size="17" fill="#fff"><rect x="${x - pw - 6}" y="${t}" width="${pw}" height="${ph}" fill="none" stroke="#5d7a70" stroke-dasharray="7 6"/><rect x="${x + pw + 6}" y="${t}" width="${pw}" height="${ph}" fill="none" stroke="#5d7a70" stroke-dasharray="7 6"/><rect x="${x}" y="${t}" width="${pw}" height="${ph}" fill="#fff" stroke="#c8981e" stroke-width="4"/><text x="${x + pw / 2}" y="${t - 16}" text-anchor="middle">${w.toFixed(2)} m wide</text><text transform="translate(${x - 14} ${t + ph / 2}) rotate(-90)" text-anchor="middle">${d.toFixed(2)} m deep</text><g fill="#15140f" text-anchor="middle"><text x="${x + pw / 2}" y="${t + ph * .34}" font-family="Marcellus,serif" font-size="${Math.min(36, Math.floor(pw / 6))}">${Number(yards)} sq yd</text><text x="${x + pw / 2}" y="${t + ph * .34 + 28}" font-size="${s}">${f(m)} sq m</text><text x="${x + pw / 2}" y="${t + ph * .34 + 52}" font-size="${s}">${f(m * 10.7639)} sq ft</text></g><g transform="translate(${x + pw / 2 - .9 * k} ${t + ph - 4.4 * k - 10})"><rect width="${1.8 * k}" height="${4.4 * k}" rx="${k * .45}" fill="#1e3a32"/><rect x="${k * .25}" y="${k}" width="${1.3 * k}" height="${k * .7}" rx="3" fill="#a9c2b8"/><rect x="${k * .25}" y="${3.1 * k}" width="${1.3 * k}" height="${k * .5}" rx="3" fill="#a9c2b8"/></g><rect y="${t + ph + 10}" width="640" height="42" fill="#152a24"/><text x="320" y="${t + ph + 37}" text-anchor="middle" font-size="15">Internal road</text></g></svg>`;
    $("title", box).textContent = `${name}: plot of ${w} by ${d} metres, drawn to scale with a car on it`;
}
const chosen = $('[data-plot][aria-pressed="true"]'); if (chosen) drawPlot(chosen);

/* Turnstile, only when it has been set up */
let ts; const turnstile = () => ts ||= new Promise((ok, no) => { const s = document.createElement("script"); s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"; s.onload = ok; s.onerror = no; document.head.append(s); });
async function guard(form) { const box = $("[data-turnstile]", form); if (!box || box.dataset.ready || !cfg.sitekey) return; box.dataset.ready = "1"; try { await turnstile(); window.turnstile.ready(() => { form.widget = window.turnstile.render(box, { sitekey: cfg.sitekey, theme: "light" }); }); } catch { delete box.dataset.ready; } }

/* forms */
const key = () => crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, "0")).join("");
const say = (form, text, bad, field) => { const m = $("[data-msg]", form); m.innerHTML = '<p class="msg"></p>'; m.firstChild.classList.toggle("bad", Boolean(bad)); m.firstChild.textContent = text; $$("[aria-invalid]", form).forEach(x => x.removeAttribute("aria-invalid")); if (field) { field.setAttribute("aria-invalid", "true"); field.focus(); } };
document.addEventListener("focusin", e => {
    const f = e.target.closest?.("form[data-enquiry],form[data-career]"); document.body.classList.toggle("typing", Boolean(f || e.target.closest?.(".finder,.bar")));
    if (f?.dataset.enquiry) { guard(f); if (!f.started) { f.started = true; track("enquiry_start", { form: f.dataset.enquiry, project: cfg.projectName }); } }
});
document.addEventListener("focusout", () => document.body.classList.remove("typing"));
document.addEventListener("submit", async e => {
    const form = e.target; if (!form.matches("[data-enquiry],[data-career]")) return;
    e.preventDefault(); if (form.busy) return;
    const v = n => form.elements[n]?.value.trim() || "", button = $("button", form);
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
        body = { v: 2, name: v("name"), phone: raw, countryCode: cc, email: v("email"), message: v("message"), budget: v("budget"), projectSlug: v("projectSlug") || (interest[0] === "@" ? "" : interest), location: interest[0] === "@" ? interest.slice(1) : "", sourceForm: form.dataset.enquiry, sourcePage: location.pathname, landingPage: first.page, referrer: first.ref, utm: first.utm, clickId: first.click, firstVisitAt: first.at, consent: true, consentText: cfg.consent, submitKey: form.key, turnstile: token, website: v("website") };
    }
    form.busy = true; button.disabled = true; const label = button.textContent; button.textContent = "Sending…";
    try {
        const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), data = await r.json().catch(() => ({}));
        if (!r.ok || !data.success) throw Object.assign(new Error(data.error || "We could not save this. Please try again, or call us."), { known: true });
        const done = document.createElement("div"); done.className = "full"; done.innerHTML = '<p class="msg" tabindex="-1"></p>'; done.firstChild.textContent = body.appliedPosition ? "Thank you. We have your application and will contact you if there is a match." : "Thank you. We have your number and will call you back.";
        form.replaceChildren(done); done.firstChild.focus();
        if (!body.appliedPosition) { sent = true; store(session, "rre_sent", "1"); if (!data.repeat) { track("enquiry_submit", { form: body.sourceForm, project: cfg.projectName || body.projectSlug }); track("generate_lead", { form: body.sourceForm }); window.fbq?.("track", "Lead", { content_name: cfg.projectName || body.projectSlug || "Website" }, { eventID: form.key }); } }
        else track("career_submit");
    } catch (error) {
        say(form, error.known ? error.message : "We could not reach the website. Check your connection and try again, or call us.", true);
        if (form.widget !== undefined) window.turnstile?.reset(form.widget);
        button.disabled = false; button.textContent = label;
    } finally { form.busy = false; }
});

/* popup: one timer per page, and the time already spent is carried to the next page */
let sent = store(session, "rre_sent") === "1";
if (cfg.popup && !sent && (cfg.popup.device === "all" || (cfg.popup.device === "phone") === matchMedia("(max-width:760px)").matches)) {
    const shownBefore = store(session, "rre_popped") === "1"; let secs = Number(store(session, "rre_secs")) || 0, due = shownBefore ? cfg.popup.every || Infinity : cfg.popup.first;
    const busy = () => dlg.open || zoom.open || document.activeElement?.closest?.("form") || document.activeElement?.tagName === "IFRAME" || $("nav.main.open") || $$("main form input:not([type=hidden]),main form textarea").some(i => i.closest("[data-enquiry],[data-career]") && (i.type === "checkbox" ? i.checked : i.value.trim())) || $("main form [data-msg] .msg:not(.bad)");
    setInterval(() => {
        if (document.hidden || sent || dlg.open) return;
        secs += 1; store(session, "rre_secs", String(secs)); if (secs < due || busy()) return;
        secs = 0; due = cfg.popup.every || Infinity; store(session, "rre_secs", "0"); store(session, "rre_popped", "1");
        const inside = $(".in", dlg); inside.replaceChildren($("#popup").content.cloneNode(true)); dlg.showModal(); $("[data-close]", dlg).focus(); track("popup_view");
    }, 1000);
}
if (cfg.project) { track("project_view", { project: cfg.projectName }); window.fbq?.("track", "ViewContent", { content_name: cfg.projectName, content_type: "product" }); }
$("[data-filter]")?.addEventListener("change", e => { if (e.target.tagName === "SELECT") e.currentTarget.requestSubmit(); });
})();
