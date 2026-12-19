(function () {
    const BLOCK_TYPES = [
        ["hero", "Hero", "Full-width page hero"],
        ["heading-text", "Heading and text", "Heading with supporting copy"],
        ["rich-text", "Rich text", "Formatted article content"],
        ["image-text", "Image with text", "Side-by-side image and copy"],
        ["full-width-image", "Full-width image", "Large responsive image"],
        ["gallery", "Image gallery", "Responsive image grid"],
        ["two-column", "Two columns", "Two content columns"],
        ["three-column", "Three columns", "Three content columns"],
        ["features", "Features", "Feature or amenity list"],
        ["statistics", "Statistics", "Highlights and numbers"],
        ["cta", "Call to action", "Heading, copy and button"],
        ["buttons", "Buttons", "One or more links"],
        ["project-cards", "Project cards", "Existing CMS projects"],
        ["testimonials", "Testimonials", "Customer quotes"],
        ["faq", "FAQ", "Expandable questions"],
        ["inquiry-form", "Inquiry form", "Contact/inquiry section"],
        ["location-map", "Location and map", "Location copy and embed"],
        ["custom-html", "Custom HTML", "Restricted custom HTML"]
    ];
    const state = { pages: [], blocks: [] };
    const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));

    async function request(path, options = {}) {
        const response = await fetch(path, {
            credentials: "same-origin",
            ...options,
            headers: { "Content-Type": "application/json", ...(options.headers || {}) }
        });
        if (response.status === 204) return null;
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "The request could not be completed.");
        return data;
    }

    function slugify(value) {
        return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 160);
    }

    function input(label, name, value = "", type = "text", placeholder = "") {
        return `<div class="col-md-6"><label class="form-label" for="${name}">${escapeHtml(label)}</label>
            <input id="${name}" class="form-control block-field" data-field="${name}" type="${type}" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}"></div>`;
    }

    function textarea(label, name, value = "", rows = 3) {
        return `<div class="col-12"><label class="form-label" for="${name}">${escapeHtml(label)}</label>
            <textarea id="${name}" class="form-control block-field" data-field="${name}" rows="${rows}">${escapeHtml(value)}</textarea></div>`;
    }

    function dataValue(data, keys) {
        for (const key of keys) if (data[key] !== undefined) return data[key];
        return "";
    }

    function linesValue(value) {
        if (Array.isArray(value)) return value.join("\n");
        return value || "";
    }

    function fieldMarkup(type, data) {
        const title = dataValue(data, ["title", "heading"]);
        const text = dataValue(data, ["text", "description", "subtitle"]);
        const common = {
            hero: [input("Heading", "title", title), textarea("Subtitle", "text", text), input("Background image", "image", data.image || data.src || ""), input("Button text", "buttonText", data.buttonText || ""), input("Button URL", "buttonUrl", data.buttonUrl || data.url || "")],
            "heading-text": [input("Heading", "title", title), textarea("Description", "text", text)],
            "rich-text": [textarea("Rich text content", "html", data.html || "", 8)],
            "image-text": [input("Heading", "title", title), textarea("Description", "text", text), input("Image", "image", data.image || data.src || ""), input("Image position", "imagePosition", data.imagePosition || "left")],
            "full-width-image": [input("Image", "image", data.image || data.src || ""), input("Alt text", "alt", data.alt || "")],
            gallery: [textarea("Images (one URL per line)", "images", linesValue(data.images), 5), input("Alt text", "alt", data.alt || "")],
            "two-column": [input("Heading", "title", title), textarea("Columns (Title | text, one per line)", "columns", linesValue(data.columns?.map(column => `${column.title || ""}|${column.text || ""}`)), 5)],
            "three-column": [input("Heading", "title", title), textarea("Columns (Title | text, one per line)", "columns", linesValue(data.columns?.map(column => `${column.title || ""}|${column.text || ""}`)), 5)],
            features: [input("Heading", "title", title), textarea("Features (Title | text, one per line)", "items", linesValue(data.items?.map(item => `${item.title || ""}|${item.text || ""}`)), 6)],
            statistics: [input("Heading", "title", title), textarea("Statistics (Value | label, one per line)", "items", linesValue(data.items?.map(item => `${item.value || item.title || ""}|${item.label || item.text || ""}`)), 6)],
            cta: [input("Heading", "title", title), textarea("Description", "text", text), input("Button text", "buttonText", data.buttonText || ""), input("Button URL", "buttonUrl", data.buttonUrl || data.url || "")],
            buttons: [textarea("Buttons (Label | URL, one per line)", "buttons", linesValue(data.buttons?.map(button => `${button.label || ""}|${button.url || ""}`)), 5)],
            "project-cards": [input("Heading", "title", title), textarea("Project slugs (one per line)", "projects", linesValue(data.projects?.map(project => typeof project === "string" ? project : project.slug || "")), 5)],
            testimonials: [input("Heading", "title", title), textarea("Testimonials (Quote | name, one per line)", "items", linesValue(data.items?.map(item => `${item.quote || item.text || ""}|${item.name || ""}`)), 6)],
            faq: [input("Heading", "title", title), textarea("FAQs (Question | Answer, one per line)", "items", linesValue(data.items?.map(item => `${item.question || ""}|${item.answer || ""}`)), 8)],
            "inquiry-form": [input("Heading", "title", title)],
            "location-map": [input("Heading", "title", title), textarea("Location description", "text", text), input("Map embed URL", "embedUrl", data.embedUrl || "")],
            "custom-html": [textarea("Restricted custom HTML", "html", data.html || "", 10)]
        };
        return (common[type] || [input("Heading", "title", title), textarea("Description", "text", text)]).join("");
    }

    function parsePairs(value) {
        return String(value || "").split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
            const parts = line.split("|");
            return [parts.shift().trim(), parts.join("|").trim()];
        });
    }

    function collectData(card) {
        const type = card.querySelector(".dynamic-block-type").value;
        const data = {};
        card.querySelectorAll(".block-field").forEach(field => { data[field.dataset.field] = field.value; });
        if (["gallery"].includes(type)) data.images = data.images ? data.images.split(/\r?\n/).map(value => value.trim()).filter(Boolean) : [];
        if (["two-column", "three-column"].includes(type)) data.columns = parsePairs(data.columns).map(([title, text]) => ({ title, text }));
        if (["features", "statistics", "testimonials", "faq"].includes(type)) {
            if (type === "features") data.items = parsePairs(data.items).map(([title, text]) => ({ title, text }));
            if (type === "statistics") data.items = parsePairs(data.items).map(([value, label]) => ({ value, label }));
            if (type === "testimonials") data.items = parsePairs(data.items).map(([quote, name]) => ({ quote, name }));
            if (type === "faq") data.items = parsePairs(data.items).map(([question, answer]) => ({ question, answer }));
        }
        if (type === "buttons") data.buttons = parsePairs(data.buttons).map(([label, url]) => ({ label, url }));
        if (type === "project-cards") data.projects = data.projects ? data.projects.split(/\r?\n/).map(value => ({ slug: value.trim() })).filter(item => item.slug) : [];
        return data;
    }

    function blockCard(section, index) {
        const card = document.createElement("div");
        card.className = "panel dynamic-page-block";
        card.draggable = true;
        card.dataset.index = String(index);
        card.dataset.blockId = section.id || "";
        card.innerHTML = `
            <div class="dynamic-block-toolbar d-flex align-items-center gap-2 mb-3">
                <i class="bi bi-grip-vertical text-secondary"></i>
                <select class="form-select form-select-sm dynamic-block-type" aria-label="Section type">
                    ${BLOCK_TYPES.map(([value, label]) => `<option value="${value}" ${section.type === value ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}
                </select>
                <button class="btn btn-outline-secondary btn-sm block-collapse" type="button" title="Collapse"><i class="bi bi-chevron-up"></i></button>
                <button class="btn btn-outline-secondary btn-sm block-up" type="button" title="Move up"><i class="bi bi-arrow-up"></i></button>
                <button class="btn btn-outline-secondary btn-sm block-down" type="button" title="Move down"><i class="bi bi-arrow-down"></i></button>
                <button class="btn btn-outline-secondary btn-sm block-duplicate" type="button" title="Duplicate"><i class="bi bi-copy"></i></button>
                <button class="btn btn-outline-danger btn-sm block-remove" type="button" title="Remove"><i class="bi bi-trash"></i></button>
            </div>
            <div class="block-editor row g-3">${fieldMarkup(section.type, section.data || {})}</div>
            <div class="row g-3 mt-2 block-appearance">
                <div class="col-md-4"><label class="form-label">Background</label><input class="form-control appearance-background" value="${escapeHtml(section.appearance?.background || "")}" placeholder="#ffffff"></div>
                <div class="col-md-4"><label class="form-label">Text alignment</label><select class="form-select appearance-align"><option value="left" ${section.appearance?.align !== "center" && section.appearance?.align !== "right" ? "selected" : ""}>Left</option><option value="center" ${section.appearance?.align === "center" ? "selected" : ""}>Center</option><option value="right" ${section.appearance?.align === "right" ? "selected" : ""}>Right</option></select></div>
                <div class="col-md-4"><label class="form-label">Spacing</label><input class="form-control appearance-spacing" value="${escapeHtml(section.appearance?.spacing || "")}" placeholder="4rem"></div>
            </div>`;
        return card;
    }

    function renderBlocks() {
        document.getElementById("dynamicPageBlocks").replaceChildren(...state.blocks.map(blockCard));
    }

    function collectBlocks() {
        return [...document.querySelectorAll(".dynamic-page-block")].map(card => ({
            id: card.dataset.blockId || "",
            type: card.querySelector(".dynamic-block-type").value,
            data: collectData(card),
            appearance: {
                background: card.querySelector(".appearance-background").value,
                align: card.querySelector(".appearance-align").value,
                spacing: card.querySelector(".appearance-spacing").value
            }
        }));
    }

    async function loadPages() {
        try {
            const data = await request("/api/cms/admin/dynamic-pages");
            state.pages = data.pages || [];
            renderRows();
        } catch (error) {
            document.getElementById("dynamicPageRows").innerHTML =
                `<tr><td colspan="6" class="empty-state">${escapeHtml(error.message)}</td></tr>`;
        }
    }

    function renderRows() {
        const search = (document.getElementById("dynamicPageSearch")?.value || "").toLowerCase();
        const status = document.getElementById("dynamicPageStatusFilter")?.value || "all";
        const sort = document.getElementById("dynamicPageSort")?.value || "updated";
        let pages = state.pages.filter(page =>
            (status === "all" || page.status === status) &&
            `${page.title} ${page.slug}`.toLowerCase().includes(search));
        pages = [...pages].sort((a, b) => sort === "title"
            ? String(a.title).localeCompare(String(b.title))
            : String(b.updated_at || "").localeCompare(String(a.updated_at || "")));
        const rows = document.getElementById("dynamicPageRows");
        if (!pages.length) {
            rows.innerHTML = '<tr><td colspan="6" class="empty-state">No pages found.</td></tr>';
            return;
        }
        rows.innerHTML = pages.map(page => `
            <tr><td><input type="checkbox" class="dynamic-page-check" value="${page.id}" aria-label="Select ${escapeHtml(page.title)}"></td>
            <td>${escapeHtml(page.title)}<div class="text-secondary small">${page.featured_image ? "Featured image set" : "No featured image"}</div></td>
            <td><code>/${escapeHtml(page.slug)}</code></td>
            <td><span class="badge ${page.status === "published" ? "text-bg-success" : "text-bg-secondary"}">${escapeHtml(page.status)}</span></td>
            <td>${escapeHtml(page.updated_at ? new Date(page.updated_at).toLocaleString() : "")}</td>
            <td class="text-end"><div class="btn-group btn-group-sm">
                <button class="btn btn-outline-secondary" type="button" data-action="edit" data-id="${page.id}">Edit</button>
                <button class="btn btn-outline-secondary" type="button" data-action="preview" data-id="${page.id}">Preview</button>
                <button class="btn btn-outline-secondary" type="button" data-action="duplicate" data-id="${page.id}">Duplicate</button>
                <button class="btn btn-outline-secondary" type="button" data-action="${page.status === "published" ? "unpublish" : "publish"}" data-id="${page.id}">${page.status === "published" ? "Unpublish" : "Publish"}</button>
                <button class="btn btn-outline-danger" type="button" data-action="delete" data-id="${page.id}">Delete</button>
            </div></td></tr>`).join("");
    }

    function openEditor(page = null) {
        document.getElementById("dynamicPageEditor").classList.remove("d-none");
        document.getElementById("dynamicPageEditorHeading").textContent = page ? "Edit page" : "Create page";
        document.getElementById("dynamicPageId").value = page?.id || "";
        document.getElementById("dynamicPageTitle").value = page?.title || "";
        document.getElementById("dynamicPageSlug").value = page?.slug || "";
        document.getElementById("dynamicPageSlug").dataset.manual = page ? "true" : "";
        document.getElementById("dynamicPageStatus").value = page?.status || "draft";
        document.getElementById("dynamicFeaturedImage").value = page?.featured_image || "";
        document.getElementById("dynamicSeoTitle").value = page?.seo_title || "";
        document.getElementById("dynamicMetaDescription").value = page?.meta_description || "";
        document.getElementById("dynamicCanonicalUrl").value = page?.canonical_url || "";
        document.getElementById("dynamicSocialTitle").value = page?.social_title || "";
        document.getElementById("dynamicSocialDescription").value = page?.social_description || "";
        document.getElementById("dynamicSocialImage").value = page?.social_image || "";
        state.blocks = page?.sections || [{ id: "", type: "heading-text", data: { title: "", text: "" }, appearance: {} }];
        renderBlocks();
        document.getElementById("dynamicPageEditor").scrollIntoView({ block: "start" });
    }

    function pagePayload() {
        return {
            title: document.getElementById("dynamicPageTitle").value,
            slug: document.getElementById("dynamicPageSlug").value,
            status: document.getElementById("dynamicPageStatus").value,
            featuredImage: document.getElementById("dynamicFeaturedImage").value,
            sections: collectBlocks(),
            seoTitle: document.getElementById("dynamicSeoTitle").value,
            metaDescription: document.getElementById("dynamicMetaDescription").value,
            canonicalUrl: document.getElementById("dynamicCanonicalUrl").value,
            socialTitle: document.getElementById("dynamicSocialTitle").value,
            socialDescription: document.getElementById("dynamicSocialDescription").value,
            socialImage: document.getElementById("dynamicSocialImage").value
        };
    }

    function showSectionLibrary() {
        document.getElementById("dynamicSectionLibrary").classList.remove("d-none");
        document.getElementById("dynamicSectionLibrary").scrollIntoView({ block: "center" });
    }

    document.querySelector('[data-view="dynamic-pages"]').addEventListener("click", loadPages);
    document.getElementById("dynamicPageSearch").addEventListener("input", renderRows);
    document.getElementById("dynamicPageStatusFilter").addEventListener("change", renderRows);
    document.getElementById("dynamicPageSort").addEventListener("change", renderRows);
    document.getElementById("addDynamicPageButton").addEventListener("click", () => openEditor());
    document.getElementById("cancelDynamicPageButton").addEventListener("click", () =>
        document.getElementById("dynamicPageEditor").classList.add("d-none"));
    document.getElementById("chooseDynamicFeaturedImage").addEventListener("click", () =>
        document.getElementById("dynamicFeaturedImageFile").click());
    document.getElementById("dynamicFeaturedImageFile").addEventListener("change", async event => {
        const file = event.target.files?.[0];
        if (!file) return;
        const form = new FormData();
        form.append("image", file);
        try {
            const response = await fetch("/api/cms/admin/uploads", {
                method: "POST",
                credentials: "same-origin",
                body: form
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.error || "Image upload failed.");
            document.getElementById("dynamicFeaturedImage").value = data.image.url;
        } catch (error) {
            alert(error.message);
        } finally {
            event.target.value = "";
        }
    });
    document.getElementById("dynamicSaveDraftButton").addEventListener("click", () => {
        document.getElementById("dynamicPageStatus").value = "draft";
        document.getElementById("dynamicPageEditor").requestSubmit();
    });
    document.getElementById("dynamicPublishButton").addEventListener("click", () => {
        document.getElementById("dynamicPageStatus").value = "published";
        document.getElementById("dynamicPageEditor").requestSubmit();
    });
    document.getElementById("dynamicPreviewButton").addEventListener("click", () => {
        const id = document.getElementById("dynamicPageId").value;
        const previewKey = id ? `rre-page-preview-${id}` : "rre-page-preview-new";
        sessionStorage.setItem(previewKey, JSON.stringify(pagePayload()));
        window.open(`/admin/preview.html${id ? `?id=${encodeURIComponent(id)}&unsaved=1` : "?unsaved=1"}`, "_blank", "noopener,noreferrer");
    });
    document.getElementById("dynamicPageTitle").addEventListener("input", event => {
        const slug = document.getElementById("dynamicPageSlug");
        if (!slug.dataset.manual) slug.value = slugify(event.target.value);
    });
    document.getElementById("dynamicPageSlug").addEventListener("input", event => event.target.dataset.manual = "true");
    document.getElementById("addDynamicBlockButton").addEventListener("click", showSectionLibrary);
    document.getElementById("closeDynamicSectionLibrary").addEventListener("click", () =>
        document.getElementById("dynamicSectionLibrary").classList.add("d-none"));
    document.getElementById("dynamicSectionLibraryList").innerHTML = BLOCK_TYPES.map(([type, label, description]) =>
        `<button class="dynamic-section-choice text-start" type="button" data-block-type="${type}"><strong>${escapeHtml(label)}</strong><small>${escapeHtml(description)}</small></button>`).join("");
    document.getElementById("dynamicSectionLibraryList").addEventListener("click", event => {
        const choice = event.target.closest("[data-block-type]");
        if (!choice) return;
        const current = collectBlocks();
        state.blocks = current;
        state.blocks.push({ id: "", type: choice.dataset.blockType, data: {}, appearance: {} });
        renderBlocks();
        document.getElementById("dynamicSectionLibrary").classList.add("d-none");
    });

    document.getElementById("dynamicPageBlocks").addEventListener("change", event => {
        if (event.target.classList.contains("dynamic-block-type")) {
            const card = event.target.closest(".dynamic-page-block");
            const type = event.target.value;
            card.querySelector(".block-editor").innerHTML = fieldMarkup(type, {});
        }
    });

    document.getElementById("dynamicPageBlocks").addEventListener("click", event => {
        const button = event.target.closest("button");
        if (!button) return;
        const card = button.closest(".dynamic-page-block");
        const index = Number(card.dataset.index);
        const current = collectBlocks();
        state.blocks = current;
        if (button.classList.contains("block-remove")) state.blocks.splice(index, 1);
        if (button.classList.contains("block-duplicate")) state.blocks.splice(index + 1, 0, JSON.parse(JSON.stringify(state.blocks[index])));
        if (button.classList.contains("block-up") && index > 0) [state.blocks[index - 1], state.blocks[index]] = [state.blocks[index], state.blocks[index - 1]];
        if (button.classList.contains("block-down") && index < state.blocks.length - 1) [state.blocks[index], state.blocks[index + 1]] = [state.blocks[index + 1], state.blocks[index]];
        if (button.classList.contains("block-collapse")) {
            const editor = card.querySelector(".block-editor");
            editor.classList.toggle("d-none");
            card.querySelector(".block-appearance").classList.toggle("d-none");
            return;
        }
        renderBlocks();
    });

    document.getElementById("dynamicPageBlocks").addEventListener("dragstart", event => {
        const card = event.target.closest(".dynamic-page-block");
        if (card) event.dataTransfer.setData("text/plain", card.dataset.index);
    });
    document.getElementById("dynamicPageBlocks").addEventListener("dragover", event => event.preventDefault());
    document.getElementById("dynamicPageBlocks").addEventListener("drop", event => {
        event.preventDefault();
        const target = event.target.closest(".dynamic-page-block");
        if (!target) return;
        const from = Number(event.dataTransfer.getData("text/plain"));
        const to = Number(target.dataset.index);
        const current = collectBlocks();
        const [moved] = current.splice(from, 1);
        current.splice(to, 0, moved);
        state.blocks = current;
        renderBlocks();
    });

    document.getElementById("dynamicPageEditor").addEventListener("submit", async event => {
        event.preventDefault();
        try {
            const id = document.getElementById("dynamicPageId").value;
            await request(id ? `/api/cms/admin/dynamic-pages/${id}` : "/api/cms/admin/dynamic-pages", {
                method: id ? "PUT" : "POST",
                body: JSON.stringify(pagePayload())
            });
            document.getElementById("dynamicPageEditor").classList.add("d-none");
            await loadPages();
            alert("Page saved.");
        } catch (error) { alert(error.message); }
    });

    document.getElementById("dynamicPageRows").addEventListener("click", async event => {
        const button = event.target.closest("[data-action]");
        if (!button) return;
        const id = button.dataset.id;
        const action = button.dataset.action;
        try {
            if (action === "edit") {
                const data = await request(`/api/cms/admin/dynamic-pages/${id}`);
                openEditor(data.page);
            } else if (action === "preview") {
                sessionStorage.removeItem(`rre-page-preview-${id}`);
                window.open(`/admin/preview.html?id=${encodeURIComponent(id)}`, "_blank", "noopener,noreferrer");
            } else if (action === "delete") {
                if (!window.confirm("Delete this page permanently?")) return;
                await request(`/api/cms/admin/dynamic-pages/${id}`, { method: "DELETE" });
                await loadPages();
            } else {
                await request(`/api/cms/admin/dynamic-pages/${id}/${action}`, { method: "POST", body: "{}" });
                await loadPages();
            }
        } catch (error) { alert(error.message); }
    });
})();
