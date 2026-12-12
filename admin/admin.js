const API_ROOT = "/api/cms";
const state = {
    admin: null,
    projectPage: 1,
    projectPages: 1,
    searchTimer: null,
    inquiryPage: 1,
    inquiryPages: 1,
    inquirySearchTimer: null,
    careerPage: 1,
    careerPages: 1,
    careerSearchTimer: null
};
const blogState = {
    posts: [],
    status: "all",
    category: "all",
    author: "all",
    sort: "updated",
    query: "",
    page: 1,
    pageSize: 10,
    selected: new Set()
};
let blogOriginalContent = "";
let blogOriginalDocument = null;
let blogEditorDirty = false;
let blogEditorSelection = null;
let blogSlugWasEdited = false;
const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById("projectModal"));

function notify(message, error = false) {
    const element = document.getElementById("notification");
    element.textContent = message;
    element.classList.toggle("error", error);
    element.classList.remove("d-none");
    window.clearTimeout(notify.timeout);
    notify.timeout = window.setTimeout(() => element.classList.add("d-none"), 5000);
}

function showLogin(message = "") {
    state.admin = null;
    document.getElementById("adminApp").classList.add("d-none");
    document.getElementById("loginScreen").classList.remove("d-none");
    document.getElementById("loginError").textContent = message;
}

function showAdmin(admin) {
    state.admin = admin;
    document.getElementById("loginScreen").classList.add("d-none");
    document.getElementById("adminApp").classList.remove("d-none");
    document.getElementById("adminEmail").textContent = admin.email;
}

async function request(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (options.body && !(options.body instanceof FormData)) {
        headers.set("Content-Type", "application/json");
    }

    const response = await fetch(`${API_ROOT}${path}`, {
        credentials: "same-origin",
        ...options,
        headers
    });
    let payload = null;
    if (response.status !== 204 &&
        response.headers.get("content-type")?.includes("application/json")) {
        try {
            payload = await response.json();
        } catch {
            payload = null;
        }
    }

    if (!response.ok) {
        if (response.status === 401 && !path.startsWith("/auth/login")) {
            showLogin("Your session ended. Sign in again to continue.");
        }
        if (response.status === 405 && path.startsWith("/auth/")) {
            throw new Error("This CMS page is being served by Live Server or another static server, which cannot handle sign-in. Stop Live Server, run `npm start` in the project folder, and open http://localhost:5000/admin/.");
        }
        throw new Error(payload?.error ||
            `The CMS server returned an unexpected response (HTTP ${response.status}). Verify that this page is served by the CMS application.`);
    }
    if (response.status !== 204 && payload === null) {
        throw new Error("The CMS server returned an invalid response. Verify that the CMS application is running.");
    }
    return payload;
}

async function uploadImage(file, replacePath) {
    const formData = new FormData();
    formData.append("image", file);
    if (replacePath) formData.append("replacePath", replacePath);
    return request("/admin/uploads", { method: "POST", body: formData });
}

async function deleteImage(path, button) {
    if (!path.trim() || !window.confirm(`Delete ${path.trim()} from GitHub? The CMS will reject deletion while content still references it.`)) {
        return;
    }
    button.disabled = true;
    try {
        await request("/admin/uploads", {
            method: "DELETE",
            body: JSON.stringify({ path: path.trim() })
        });
        notify("Unused image deletion committed to GitHub.");
    } catch (error) {
        notify(error.message, true);
    } finally {
        button.disabled = false;
    }
}

function statusPill(status) {
    const pill = document.createElement("span");
    pill.className = `status-pill status-${status}`;
    pill.textContent = status;
    return pill;
}

function tableMessage(tbody, columns, message) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = columns;
    cell.className = "empty-state";
    cell.textContent = message;
    row.append(cell);
    tbody.replaceChildren(row);
}

function setView(name) {
    document.querySelectorAll(".view-section").forEach(section => {
        section.classList.toggle("d-none", section.id !== `view-${name}`);
    });
    document.querySelectorAll("[data-view]").forEach(button => {
        button.classList.toggle("active", button.dataset.view === name && button.classList.contains("nav-link"));
    });
    const heading = {
        dashboard: "Dashboard",
        inquiries: "Enquiries",
        careers: "Career applications",
        projects: "Projects",
        blog: "Blog posts",
        pages: "Page SEO",
        settings: "Contact settings"
    }[name];
    const pageHeading = document.getElementById("pageHeading");
    pageHeading.textContent = heading;
    pageHeading.hidden = ["inquiries", "careers", "projects", "blog", "pages", "settings"].includes(name);
    document.getElementById("sidebar").classList.remove("open");

    if (name === "dashboard") loadDashboard();
    if (name === "inquiries") loadInquiries();
    if (name === "careers") loadCareerApplications();
    if (name === "projects") loadProjects();
    if (name === "blog") loadBlogPosts();
    if (name === "pages") loadPages();
    if (name === "settings") loadSettings();
}

async function loadDashboard() {
    const cards = document.getElementById("dashboardCards");
    cards.replaceChildren(Object.assign(document.createElement("div"), {
        className: "col-12 stat-card loading-placeholder",
        textContent: "Loading content summary..."
    }));
    try {
        const { projects, pages, blog, inquiries, careers } = await request("/admin/summary");
        const values = [
            ["Published projects", projects.published || 0, "Visible on the public portfolio"],
            ["Draft projects", projects.draft || 0, "Not shown to public visitors"],
            ["Managed pages", pages.published || 0, "Page metadata and publication controls"],
            ["Published articles", blog.published || 0, `${blog.draft || 0} unpublished drafts`],
            ["Enquiries", Object.values(inquiries || {}).reduce((total, count) => total + count, 0), `${inquiries?.new || 0} new`],
            ["Career applications", Object.values(careers || {}).reduce((total, count) => total + count, 0), `${careers?.new || 0} new`]
        ];
        cards.replaceChildren(...values.map(([label, count, note]) => {
            const column = document.createElement("div");
            column.className = "col-md-3";
            const card = document.createElement("div");
            card.className = "stat-card";
            const title = document.createElement("span");
            title.className = "stat-label";
            title.textContent = label;
            const value = document.createElement("strong");
            value.className = "stat-value";
            value.textContent = count;
            const detail = document.createElement("span");
            detail.className = "stat-note";
            detail.textContent = note;
            card.append(title, value, detail);
            column.append(card);
            return column;
        }));
    } catch (error) {
        cards.replaceChildren(Object.assign(document.createElement("div"), {
            className: "col-12 empty-state",
            textContent: error.message
        }));
    }
}

async function loadInquiries() {
    const rows = document.getElementById("inquiryRows");
    tableMessage(rows, 4, "Loading enquiries...");
    const query = new URLSearchParams({
        page: String(state.inquiryPage),
        status: document.getElementById("inquiryStatusFilter").value,
        search: document.getElementById("inquirySearch").value.trim()
    });
    try {
        const result = await request(`/admin/inquiries?${query}`);
        state.inquiryPage = result.page;
        state.inquiryPages = Math.max(1, result.pages);
        document.getElementById("inquiryPaginationLabel").textContent =
            `${result.total} enquiries · Page ${result.page} of ${result.pages}`;
        document.getElementById("inquiriesPrevious").disabled = result.page <= 1;
        document.getElementById("inquiriesNext").disabled = result.page >= result.pages;

        if (!result.inquiries.length) {
            tableMessage(rows, 4, "No enquiries match this filter.");
            return;
        }

        rows.replaceChildren(...result.inquiries.map(inquiry => {
            const row = document.createElement("tr");
            const contact = document.createElement("td");
            const identity = document.createElement("div");
            const name = document.createElement("strong");
            name.textContent = inquiry.name;
            const phone = document.createElement("div");
            phone.textContent = inquiry.phone;
            identity.append(name, phone);
            const budget = document.createElement("small");
            budget.className = "d-block text-secondary";
            budget.textContent = `Budget: ${inquiry.budget || "Not provided"}`;
            identity.append(budget);
            if (inquiry.email) {
                const email = document.createElement("div");
                email.textContent = inquiry.email;
                identity.append(email);
            }
            if (inquiry.message && inquiry.message !== `Budget: ${inquiry.budget}`) {
                const message = document.createElement("small");
                message.className = "d-block text-secondary mt-1";
                message.textContent = inquiry.message;
                identity.append(message);
            }
            contact.append(identity);

            const source = document.createElement("td");
            const project = document.createElement("strong");
            project.textContent = inquiry.project_name || "General enquiry";
            const sourceLabel = document.createElement("small");
            sourceLabel.className = "d-block text-secondary";
            sourceLabel.textContent = `${inquiry.source_form} · ${inquiry.source_page}`;
            source.append(project, sourceLabel);

            const received = document.createElement("td");
            received.textContent = new Date(inquiry.submitted_at).toLocaleString();

            const statusCell = document.createElement("td");
            const status = document.createElement("select");
            status.className = "form-select form-select-sm";
            status.setAttribute("aria-label", `Status for enquiry from ${inquiry.name}`);
            for (const [value, label] of [["new", "New"], ["contacted", "Contacted"], ["closed", "Closed"]]) {
                const option = document.createElement("option");
                option.value = value;
                option.textContent = label;
                status.append(option);
            }
            status.value = inquiry.status;
            status.addEventListener("change", async () => {
                status.disabled = true;
                try {
                    await request(`/admin/inquiries/${inquiry.id}/status`, {
                        method: "PATCH",
                        body: JSON.stringify({ status: status.value })
                    });
                    notify("Enquiry status updated.");
                    await Promise.all([loadInquiries(), loadDashboard()]);
                } catch (error) {
                    notify(error.message, true);
                    await loadInquiries();
                }
            });
            statusCell.append(status);
            row.append(contact, source, received, statusCell);
            return row;
        }));
    } catch (error) {
        tableMessage(rows, 4, error.message);
        document.getElementById("inquiryPaginationLabel").textContent = "Could not load enquiries.";
    }
}

async function loadCareerApplications() {
    const rows = document.getElementById("careerRows");
    tableMessage(rows, 4, "Loading career applications...");
    const query = new URLSearchParams({
        page: String(state.careerPage),
        status: document.getElementById("careerStatusFilter").value,
        search: document.getElementById("careerSearch").value.trim()
    });
    try {
        const result = await request(`/admin/careers?${query}`);
        state.careerPage = result.page;
        state.careerPages = Math.max(1, result.pages);
        document.getElementById("careerPaginationLabel").textContent =
            `${result.total} applications · Page ${result.page} of ${result.pages}`;
        document.getElementById("careersPrevious").disabled = result.page <= 1;
        document.getElementById("careersNext").disabled = result.page >= result.pages;

        if (!result.applications.length) {
            tableMessage(rows, 4, "No applications match this filter.");
            return;
        }

        rows.replaceChildren(...result.applications.map(application => {
            const row = document.createElement("tr");
            const applicant = document.createElement("td");
            const name = document.createElement("strong");
            name.textContent = application.name;
            const phone = document.createElement("div");
            phone.textContent = application.phone;
            applicant.append(name, phone);
            if (application.email) {
                const email = document.createElement("div");
                email.textContent = application.email;
                applicant.append(email);
            }

            const details = document.createElement("td");
            const position = document.createElement("strong");
            position.textContent = application.applied_position;
            const qualification = document.createElement("small");
            qualification.className = "d-block text-secondary";
            qualification.textContent = `${application.qualification} · ${application.experience}`;
            const address = document.createElement("small");
            address.className = "d-block text-secondary";
            address.textContent = application.address;
            details.append(position, qualification, address);
            if (application.resume_url) {
                let resumeUrl;
                try {
                    const parsed = new URL(application.resume_url);
                    if (parsed.protocol === "https:") resumeUrl = parsed.href;
                } catch {
                    resumeUrl = null;
                }
                const resume = document.createElement(resumeUrl ? "a" : "small");
                resume.className = "d-block";
                resume.textContent = resumeUrl ? "View resume" : "Resume link unavailable";
                if (resumeUrl) {
                    resume.href = resumeUrl;
                    resume.target = "_blank";
                    resume.rel = "noopener noreferrer";
                }
                details.append(resume);
            }
            if (application.cover_letter) {
                const coverLetter = document.createElement("small");
                coverLetter.className = "d-block text-secondary mt-1";
                coverLetter.textContent = application.cover_letter;
                details.append(coverLetter);
            }

            const received = document.createElement("td");
            received.textContent = new Date(application.submitted_at).toLocaleString();
            const statusCell = document.createElement("td");
            const status = document.createElement("select");
            status.className = "form-select form-select-sm";
            status.setAttribute("aria-label", `Status for career application from ${application.name}`);
            for (const [value, label] of [["new", "New"], ["contacted", "Contacted"], ["closed", "Closed"]]) {
                const option = document.createElement("option");
                option.value = value;
                option.textContent = label;
                status.append(option);
            }
            status.value = application.status;
            status.addEventListener("change", async () => {
                status.disabled = true;
                try {
                    await request(`/admin/careers/${application.id}/status`, {
                        method: "PATCH",
                        body: JSON.stringify({ status: status.value })
                    });
                    notify("Career application status updated.");
                    await Promise.all([loadCareerApplications(), loadDashboard()]);
                } catch (error) {
                    notify(error.message, true);
                    await loadCareerApplications();
                }
            });
            statusCell.append(status);
            row.append(applicant, details, received, statusCell);
            return row;
        }));
    } catch (error) {
        tableMessage(rows, 4, error.message);
        document.getElementById("careerPaginationLabel").textContent = "Could not load career applications.";
    }
}

async function loadProjects() {
    const rows = document.getElementById("projectRows");
    tableMessage(rows, 5, "Loading projects...");
    const query = new URLSearchParams({
        page: String(state.projectPage),
        status: document.getElementById("projectStatus").value,
        search: document.getElementById("projectSearch").value.trim()
    });
    try {
        const result = await request(`/admin/projects?${query}`);
        state.projectPages = Math.max(1, result.pages);
        document.getElementById("projectPaginationLabel").textContent =
            result.total ? `Page ${result.page} of ${result.pages} · ${result.total} projects` : "No projects";
        document.getElementById("projectsPrevious").disabled = result.page <= 1;
        document.getElementById("projectsNext").disabled = result.page >= result.pages;

        if (!result.projects.length) {
            tableMessage(rows, 5, "No projects match this filter.");
            return;
        }

        rows.replaceChildren(...result.projects.map(project => {
            const row = document.createElement("tr");
            const projectCell = document.createElement("td");
            const identity = document.createElement("div");
            identity.className = "project-cell";
            if (project.card_image) {
                const image = document.createElement("img");
                image.className = "project-thumb";
                image.src = project.card_image;
                image.alt = "";
                identity.append(image);
            }
            const name = document.createElement("div");
            const strong = document.createElement("strong");
            strong.textContent = project.name;
            const slug = document.createElement("small");
            slug.textContent = project.page_path;
            name.append(strong, slug);
            identity.append(name);
            projectCell.append(identity);

            const location = document.createElement("td");
            location.textContent = [project.location_label, project.location].filter(Boolean).join(" · ") || "Not set";
            const status = document.createElement("td");
            status.append(statusPill(project.status));
            const updated = document.createElement("td");
            updated.textContent = new Date(project.updated_at).toLocaleDateString();
            const actions = document.createElement("td");
            actions.className = "text-end";
            const edit = document.createElement("button");
            edit.className = "btn btn-sm btn-outline-secondary";
            edit.type = "button";
            edit.textContent = "Edit";
            edit.addEventListener("click", () => openProject(project.slug));
            actions.append(edit);
            row.append(projectCell, location, status, updated, actions);
            return row;
        }));
    } catch (error) {
        tableMessage(rows, 5, error.message);
    }
}

async function loadBlogPosts() {
    const rows = document.getElementById("blogRows");
    tableMessage(rows, 7, "Loading posts...");
    try {
        const { posts } = await request("/admin/blog");
        blogState.posts = Array.isArray(posts) ? posts : [];
        const existingSlugs = new Set(blogState.posts.map(post => post.slug));
        blogState.selected = new Set([...blogState.selected].filter(slug => existingSlugs.has(slug)));
        populateBlogFilters();
        renderBlogPosts();
    } catch (error) {
        tableMessage(rows, 7, error.message);
    }
}

function populateBlogFilters() {
    const categories = [...new Set(blogState.posts.map(post => post.category).filter(Boolean))]
        .sort((left, right) => left.localeCompare(right));
    const authors = [...new Set(blogState.posts.map(post => post.author).filter(Boolean))]
        .sort((left, right) => left.localeCompare(right));
    const categorySelect = document.getElementById("blogCategoryFilter");
    const authorSelect = document.getElementById("blogAuthorFilter");
    const fill = (select, firstLabel, values, selected) => {
        const options = [new Option(firstLabel, "all"), ...values.map(value => new Option(value, value))];
        select.replaceChildren(...options);
        select.value = values.includes(selected) ? selected : "all";
    };
    fill(categorySelect, "All categories", categories, blogState.category);
    fill(authorSelect, "All authors", authors, blogState.author);
    blogState.category = categorySelect.value;
    blogState.author = authorSelect.value;
}

function blogStatusCounts() {
    return {
        all: blogState.posts.length,
        published: blogState.posts.filter(post => post.status === "published").length,
        draft: blogState.posts.filter(post => post.status === "draft").length
    };
}

function renderBlogSummary() {
    const counts = blogStatusCounts();
    document.getElementById("blogCountAll").textContent = counts.all;
    document.getElementById("blogCountPublished").textContent = counts.published;
    document.getElementById("blogCountDraft").textContent = counts.draft;
    const summary = document.getElementById("blogSummary");
    const cards = [
        ["All posts", counts.all, "Every article in your library"],
        ["Published", counts.published, "Visible to blog visitors"],
        ["Drafts", counts.draft, "Only visible to administrators"]
    ];
    summary.replaceChildren(...cards.map(([label, count, note]) => {
        const card = document.createElement("div");
        card.className = "blog-summary-card";
        const name = document.createElement("span");
        name.textContent = label;
        const value = document.createElement("strong");
        value.textContent = count;
        const detail = document.createElement("small");
        detail.textContent = note;
        card.append(name, value, detail);
        return card;
    }));
    document.querySelectorAll("[data-blog-status]").forEach(button => {
        const active = button.dataset.blogStatus === blogState.status;
        button.classList.toggle("active", active);
        button.setAttribute("aria-selected", String(active));
    });
}

function blogImagePathAllowed(value) {
    return typeof value === "string" &&
        /^\/(?:images|uploads)\//.test(value) &&
        !value.includes("..") &&
        !/[\\\u0000-\u001f]/.test(value);
}

function setBlogImagePreview(inputId, previewId) {
    const input = document.getElementById(inputId);
    const preview = document.getElementById(previewId);
    const path = input.value.trim();
    if (!blogImagePathAllowed(path)) {
        preview.removeAttribute("src");
        preview.classList.add("d-none");
        return;
    }
    preview.src = path;
    preview.classList.remove("d-none");
}

function formatBlogDate(value) {
    if (!value) return "—";
    const date = new Date(`${value}T00:00:00`);
    return Number.isNaN(date.getTime())
        ? value
        : new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).format(date);
}

function getVisibleBlogPosts() {
    return window.BlogAdminUI.filterAndSortPosts(blogState.posts, {
        query: blogState.query,
        status: blogState.status,
        category: blogState.category,
        author: blogState.author,
        sort: blogState.sort
    });
}

function renderBlogPosts() {
    const rows = document.getElementById("blogRows");
    const allVisiblePosts = getVisibleBlogPosts();
    const page = window.BlogAdminUI.paginatePosts(
        allVisiblePosts,
        blogState.page,
        blogState.pageSize
    );
    blogState.page = page.page;
    renderBlogSummary();
    if (!blogState.posts.length) {
        tableMessage(rows, 7, "No blog posts yet. Create the first post to get started.");
    } else if (!allVisiblePosts.length) {
        tableMessage(rows, 7, "No posts match these filters. Try changing your search or filters.");
    } else {
        rows.replaceChildren(...page.items.map(renderBlogRow));
    }

    document.getElementById("blogPageLabel").textContent =
        `Showing ${page.start}–${page.end} of ${page.total}`;
    document.getElementById("blogPrevious").disabled = page.page <= 1;
    document.getElementById("blogNext").disabled = page.page >= page.totalPages;
    const selectPage = document.getElementById("blogSelectPage");
    selectPage.checked = page.items.length > 0 &&
        page.items.every(post => blogState.selected.has(post.slug));
    selectPage.indeterminate = !selectPage.checked &&
        page.items.some(post => blogState.selected.has(post.slug));
    const selectedCount = blogState.selected.size;
    document.getElementById("blogSelectionCount").textContent = selectedCount
        ? `${selectedCount} post${selectedCount === 1 ? "" : "s"} selected`
        : "No posts selected";
    document.querySelectorAll("[data-blog-bulk-action]").forEach(button => {
        button.disabled = selectedCount === 0;
    });
}

function renderBlogRow(post) {
    const row = document.createElement("tr");
    const checkCell = document.createElement("td");
    checkCell.className = "blog-check-column";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = blogState.selected.has(post.slug);
    checkbox.setAttribute("aria-label", `Select ${post.title}`);
    checkbox.addEventListener("change", () => {
        if (checkbox.checked) blogState.selected.add(post.slug);
        else blogState.selected.delete(post.slug);
        renderBlogPosts();
    });
    checkCell.append(checkbox);

    const articleCell = document.createElement("td");
    const identity = document.createElement("div");
    identity.className = "blog-article-cell";
    if (blogImagePathAllowed(post.featured_image)) {
        const image = document.createElement("img");
        image.className = "blog-list-thumb";
        image.src = post.featured_image;
        image.alt = "";
        image.loading = "lazy";
        identity.append(image);
    } else {
        const placeholder = document.createElement("span");
        placeholder.className = "blog-list-thumb blog-image-placeholder";
        const icon = document.createElement("i");
        icon.className = "bi bi-image";
        icon.setAttribute("aria-hidden", "true");
        placeholder.append(icon);
        identity.append(placeholder);
    }
    const name = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = post.title;
    const slug = document.createElement("small");
    slug.textContent = `/blog/${post.slug}`;
    name.append(title, slug);
    identity.append(name);
    articleCell.append(identity);

    const status = document.createElement("td");
    status.append(statusPill(post.status));
    const author = document.createElement("td");
    author.textContent = post.author || "Raj Real Estate";
    const category = document.createElement("td");
    const categoryName = document.createElement("span");
    categoryName.className = "blog-category-label";
    categoryName.textContent = post.category || "Uncategorized";
    category.append(categoryName);
    (Array.isArray(post.tags) ? post.tags : []).forEach(tag => {
        const tagBadge = document.createElement("span");
        tagBadge.className = "blog-tag";
        tagBadge.textContent = tag;
        category.append(tagBadge);
    });
    const date = document.createElement("td");
    date.textContent = formatBlogDate(post.published_at);
    const actions = document.createElement("td");
    actions.className = "blog-actions-cell";
    const edit = document.createElement("button");
    edit.className = "btn btn-sm blog-action blog-action-edit";
    edit.type = "button";
    edit.textContent = "Edit";
    edit.setAttribute("aria-label", `Edit ${post.title}`);
    edit.addEventListener("click", () => fillBlogForm(post));
    const toggle = document.createElement("button");
    toggle.className = `btn btn-sm blog-action ${post.status === "published" ? "blog-action-unpublish" : "blog-action-publish"}`;
    toggle.type = "button";
    toggle.textContent = post.status === "published" ? "Unpublish" : "Publish";
    toggle.setAttribute("aria-label", `${toggle.textContent} ${post.title}`);
    toggle.addEventListener("click", () => updateBlogStatus(post, toggle));
    const remove = document.createElement("button");
    remove.className = "btn btn-sm blog-action blog-action-delete";
    remove.type = "button";
    remove.textContent = "Delete";
    remove.setAttribute("aria-label", `Delete ${post.title}`);
    remove.addEventListener("click", () => deleteBlogPost(post, remove));
    actions.append(edit, toggle, remove);
    row.append(checkCell, articleCell, status, author, category, date, actions);
    return row;
}

function fillBlogForm(post = null) {
    const form = document.getElementById("blogForm");
    form.reset();
    document.getElementById("blogOriginalSlug").value = post?.slug || "";
    document.getElementById("blogTitle").value = post?.title || "";
    document.getElementById("blogSlug").value = post?.slug || "";
    blogSlugWasEdited = Boolean(post);
    const slugLocked = window.BlogAdminUI.slugIsLocked(post);
    document.getElementById("blogSlug").readOnly = slugLocked;
    document.getElementById("blogSlugLockedNote").classList.toggle("d-none", !slugLocked);
    document.getElementById("blogCategory").value = post?.category || "";
    document.getElementById("blogPublishedAt").value = post?.published_at || new Date().toISOString().slice(0, 10);
    document.getElementById("blogExcerpt").value = post?.excerpt || "";
    document.getElementById("blogAuthor").value = post?.author || "Raj Real Estate";
    document.getElementById("blogTags").value = (post?.tags || []).join(", ");
    document.getElementById("blogSeoTitle").value = post?.seo_title || "";
    document.getElementById("blogSeoDescription").value = post?.seo_description || "";
    document.getElementById("blogCanonicalUrl").value = post?.canonical_url || "";
    document.getElementById("blogSocialTitle").value = post?.social_title || "";
    document.getElementById("blogSocialDescription").value = post?.social_description || "";
    document.getElementById("blogSocialImage").value = post?.social_image || "";
    document.getElementById("blogFeaturedImage").value = post?.featured_image || "";
    const status = post?.status || "draft";
    document.getElementById("blogStatus").value = status;
    document.getElementById("blogStatusDisplay").value = status;
    document.getElementById("blogFormHeading").textContent = post ? "Edit post" : "New post";
    document.getElementById("blogPublishButton").textContent =
        post?.status === "published" ? "Update published post" : "Publish";
    blogOriginalContent = post?.content || "";
    blogOriginalDocument = post?.content_document || null;
    blogEditorDirty = false;
    blogEditorSelection = null;
    const contentDocument = blogOriginalDocument ||
        window.BlogAdminUI.legacyContentToDocument(blogOriginalContent);
    renderBlogEditorContent(contentDocument);
    document.getElementById("blogPreview").classList.add("d-none");
    updateBlogMetadataCounters();
    setBlogImagePreview("blogFeaturedImage", "blogFeaturedImagePreview");
    setBlogImagePreview("blogSocialImage", "blogSocialImagePreview");
    document.getElementById("blogDashboard").classList.add("d-none");
    form.classList.remove("d-none");
    form.scrollIntoView({ behavior: "smooth", block: "start" });
}

function blogFormPayload(status = document.getElementById("blogStatus").value) {
    const contentDocument = blogEditorDirty
        ? blogEditorToDocument()
        : blogOriginalDocument;
    return {
        slug: document.getElementById("blogSlug").value,
        title: document.getElementById("blogTitle").value,
        category: document.getElementById("blogCategory").value,
        author: document.getElementById("blogAuthor").value,
        tags: window.BlogAdminUI.parseTags(document.getElementById("blogTags").value),
        publishedAt: document.getElementById("blogPublishedAt").value,
        excerpt: document.getElementById("blogExcerpt").value,
        content: blogEditorDirty
            ? window.BlogAdminUI.documentToPlainText(contentDocument)
            : blogOriginalContent,
        contentDocument,
        featuredImage: document.getElementById("blogFeaturedImage").value,
        seoTitle: document.getElementById("blogSeoTitle").value,
        seoDescription: document.getElementById("blogSeoDescription").value,
        canonicalUrl: document.getElementById("blogCanonicalUrl").value,
        socialTitle: document.getElementById("blogSocialTitle").value,
        socialDescription: document.getElementById("blogSocialDescription").value,
        socialImage: document.getElementById("blogSocialImage").value,
        status
    };
}

function blogPayloadFromPost(post, status) {
    return {
        slug: post.slug,
        title: post.title,
        excerpt: post.excerpt,
        content: post.content || "",
        contentDocument: post.content_document || undefined,
        category: post.category,
        author: post.author || "Raj Real Estate",
        tags: Array.isArray(post.tags) ? post.tags : [],
        featuredImage: post.featured_image,
        publishedAt: post.published_at,
        seoTitle: post.seo_title || "",
        seoDescription: post.seo_description || "",
        canonicalUrl: post.canonical_url || "",
        socialTitle: post.social_title || "",
        socialDescription: post.social_description || "",
        socialImage: post.social_image || "",
        status
    };
}

function blogImageBlock(img) {
    const src = img.getAttribute("src") || "";
    if (!blogImagePathAllowed(src)) return null;
    return { type: "image", src, alt: img.getAttribute("alt") || "" };
}

function captureBlogEditorSelection() {
    const editor = document.getElementById("blogContentEditor");
    const selection = window.getSelection();
    if (selection?.rangeCount && editor.contains(selection.anchorNode)) {
        blogEditorSelection = selection.getRangeAt(0).cloneRange();
    }
}

function restoreBlogEditorSelection() {
    const editor = document.getElementById("blogContentEditor");
    if (!blogEditorSelection || !editor.contains(blogEditorSelection.startContainer)) {
        blogEditorSelection = null;
        return;
    }
    const selection = window.getSelection();
    if (!selection) return;
    selection.removeAllRanges();
    selection.addRange(blogEditorSelection);
}

function insertBlogImage(src) {
    if (!blogImagePathAllowed(src)) {
        notify("The uploaded image returned an invalid site path.", true);
        return;
    }
    const editor = document.getElementById("blogContentEditor");
    const image = document.createElement("img");
    image.src = src;
    image.alt = "";
    image.className = "blog-rich-image";
    const block = document.createElement("p");
    block.className = "blog-editor-image-block";
    block.append(image);

    editor.focus();
    let anchor = blogEditorSelection?.startContainer;
    if (anchor?.nodeType === Node.TEXT_NODE) anchor = anchor.parentElement;
    while (anchor && anchor.parentElement !== editor && anchor !== editor) {
        anchor = anchor.parentElement;
    }
    if (anchor && anchor.parentElement === editor) anchor.after(block);
    else editor.append(block);

    const range = document.createRange();
    range.setStartAfter(block);
    range.collapse(true);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    blogEditorSelection = range.cloneRange();
    blogEditorDirty = true;
}

function blogInlineContent(nodes, marks = [], href = "") {
    const result = [];
    nodes.forEach(node => {
        if (node.nodeType === Node.TEXT_NODE) {
            if (node.nodeValue) {
                const text = { type: "text", text: node.nodeValue, marks: [...new Set(marks)] };
                if (href) text.href = href;
                result.push(text);
            }
            return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        const tag = node.tagName.toLowerCase();
        if (tag === "img") return;
        if (tag === "br") {
            result.push({ type: "text", text: "\n", marks: [...new Set(marks)] });
            return;
        }
        const nextMarks = [...marks];
        if (["b", "strong"].includes(tag)) nextMarks.push("bold");
        if (["i", "em"].includes(tag)) nextMarks.push("italic");
        if (tag === "u") nextMarks.push("underline");
        if (["s", "strike", "del"].includes(tag)) nextMarks.push("strike");
        const nextHref = tag === "a" ? safeBlogHref(node.getAttribute("href")) : href;
        result.push(...blogInlineContent(node.childNodes, nextMarks, nextHref));
    });
    return result;
}

function safeBlogHref(value) {
    if (!value || /[\u0000-\u0020\\]/.test(value)) return "";
    if (value.startsWith("/")) return value.startsWith("//") ? "" : value;
    try {
        const url = new URL(value);
        return ["http:", "https:", "mailto:"].includes(url.protocol) &&
            !url.username && !url.password ? value : "";
    } catch {
        return "";
    }
}

function blogBlocksFromNodes(nodes) {
    const blocks = [];
    nodes.forEach(node => {
        if (node.nodeType === Node.TEXT_NODE) {
            if (node.nodeValue.trim()) {
                blocks.push({
                    type: "paragraph",
                    children: [{ type: "text", text: node.nodeValue, marks: [] }]
                });
            }
            return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        const tag = node.tagName.toLowerCase();
        if (tag === "img") {
            const image = blogImageBlock(node);
            if (image) blocks.push(image);
            return;
        }
        if (tag === "div") {
            blocks.push(...blogBlocksFromNodes(node.childNodes));
            return;
        }
        if (tag === "ul" || tag === "ol") {
            const children = [...node.children]
                .filter(item => item.tagName.toLowerCase() === "li")
                .map(item => ({
                    type: "listItem",
                    children: blogInlineContent(item.childNodes)
                }));
            blocks.push({ type: "list", ordered: tag === "ol", children });
            return;
        }
        if (tag === "p" && node.children.length === 1 &&
            node.children[0].tagName.toLowerCase() === "img" &&
            !node.textContent.trim()) {
            const image = blogImageBlock(node.children[0]);
            if (image) blocks.push(image);
            return;
        }
        const children = blogInlineContent(node.childNodes);
        if (tag === "h2" || tag === "h3") {
            blocks.push({ type: "heading", level: Number(tag.slice(1)), children });
        } else if (tag === "blockquote") {
            blocks.push({ type: "blockquote", children });
        } else {
            blocks.push({ type: "paragraph", children });
        }
    });
    return blocks;
}

function blogEditorToDocument() {
    return {
        type: "doc",
        children: blogBlocksFromNodes(document.getElementById("blogContentEditor").childNodes)
    };
}

function renderBlogInline(nodes, parent) {
    (nodes || []).forEach(item => {
        if (item.type !== "text") return;
        let content = document.createTextNode(item.text || "");
        (item.marks || []).forEach(mark => {
            const tag = { bold: "strong", italic: "em", underline: "u", strike: "s" }[mark];
            if (!tag) return;
            const wrapper = document.createElement(tag);
            wrapper.append(content);
            content = wrapper;
        });
        if (item.href) {
            const link = document.createElement("a");
            link.href = safeBlogHref(item.href) || "#";
            link.rel = "noopener noreferrer";
            link.append(content);
            content = link;
        }
        parent.append(content);
    });
}

function renderBlogBlock(block) {
    if (block.type === "image") {
        if (!blogImagePathAllowed(block.src)) return null;
        const image = document.createElement("img");
        image.src = block.src;
        image.alt = block.alt || "";
        image.loading = "lazy";
        image.className = "blog-rich-image";
        return image;
    }
    if (block.type === "list") {
        const list = document.createElement(block.ordered ? "ol" : "ul");
        (block.children || []).forEach(item => {
            const entry = document.createElement("li");
            renderBlogInline(item.children, entry);
            list.append(entry);
        });
        return list;
    }
    const tag = block.type === "heading"
        ? (block.level === 3 ? "h3" : "h2")
        : block.type === "blockquote" ? "blockquote" : "p";
    const element = document.createElement(tag);
    renderBlogInline(block.children, element);
    return element;
}

function renderBlogEditorContent(contentDocument) {
    const editor = document.getElementById("blogContentEditor");
    const fragment = document.createDocumentFragment();
    (contentDocument?.children || []).forEach(block => {
        const element = renderBlogBlock(block);
        if (element) fragment.append(element);
    });
    editor.replaceChildren(fragment);
}

function updateBlogMetadataCounters() {
    const title = document.getElementById("blogSeoTitle");
    const description = document.getElementById("blogSeoDescription");
    document.getElementById("blogSeoTitleCount").textContent = title.value.length;
    document.getElementById("blogSeoDescriptionCount").textContent = description.value.length;
}

function updateBlogPreview() {
    const title = document.getElementById("blogTitle").value.trim();
    const seoTitle = document.getElementById("blogSeoTitle").value.trim() || title;
    const description = document.getElementById("blogSeoDescription").value.trim() ||
        document.getElementById("blogExcerpt").value.trim();
    const preview = document.getElementById("blogPreview");
    document.getElementById("blogPreviewSeoTitle").textContent = seoTitle || "Article title";
    document.getElementById("blogPreviewCanonical").textContent =
        document.getElementById("blogCanonicalUrl").value.trim() ||
        new URL(`/blog/${encodeURIComponent(document.getElementById("blogSlug").value)}`, window.location.origin).href;
    document.getElementById("blogPreviewSeoDescription").textContent = description;
    document.getElementById("blogPreviewSocialTitle").textContent =
        document.getElementById("blogSocialTitle").value.trim() || seoTitle || "Article title";
    document.getElementById("blogPreviewSocialDescription").textContent =
        document.getElementById("blogSocialDescription").value.trim() || description;
    document.getElementById("blogPreviewTitle").textContent = title;
    document.getElementById("blogPreviewMeta").textContent =
        `${document.getElementById("blogAuthor").value} · ${formatBlogDate(document.getElementById("blogPublishedAt").value)}`;
    document.getElementById("blogPreviewExcerpt").textContent =
        document.getElementById("blogExcerpt").value;
    const featuredPath = document.getElementById("blogFeaturedImage").value.trim();
    const featured = document.getElementById("blogPreviewFeaturedImage");
    if (blogImagePathAllowed(featuredPath)) {
        featured.src = featuredPath;
        featured.classList.remove("d-none");
    } else {
        featured.removeAttribute("src");
        featured.classList.add("d-none");
    }
    const socialPath = document.getElementById("blogSocialImage").value.trim() || featuredPath;
    const socialImage = document.getElementById("blogPreviewSocialImage");
    if (blogImagePathAllowed(socialPath)) {
        socialImage.src = socialPath;
        socialImage.classList.remove("d-none");
    } else {
        socialImage.removeAttribute("src");
        socialImage.classList.add("d-none");
    }
    const body = document.getElementById("blogPreviewBody");
    const fragment = document.createDocumentFragment();
    blogEditorToDocument().children.forEach(block => {
        const element = renderBlogBlock(block);
        if (element) fragment.append(element);
    });
    body.replaceChildren(fragment);
    preview.classList.remove("d-none");
    preview.scrollIntoView({ behavior: "smooth", block: "start" });
}

function closeBlogEditor() {
    document.getElementById("blogForm").classList.add("d-none");
    document.getElementById("blogDashboard").classList.remove("d-none");
}

async function updateBlogStatus(post, button) {
    const status = post.status === "published" ? "draft" : "published";
    button.disabled = true;
    button.textContent = status === "published" ? "Publishing..." : "Unpublishing...";
    try {
        await request(`/admin/blog/${encodeURIComponent(post.slug)}`, {
            method: "PUT",
            body: JSON.stringify(blogPayloadFromPost(post, status))
        });
        notify(status === "published" ? "Post published." : "Post unpublished.");
        await Promise.all([loadBlogPosts(), loadDashboard()]);
    } catch (error) {
        notify(error.message, true);
    } finally {
        button.disabled = false;
    }
}

async function deleteBlogPost(post, button) {
    if (!window.confirm(`Permanently delete "${post.title}"? This cannot be undone.`)) return;
    button.disabled = true;
    button.textContent = "Deleting...";
    try {
        await request(`/admin/blog/${encodeURIComponent(post.slug)}`, { method: "DELETE" });
        blogState.selected.delete(post.slug);
        notify("Post deleted.");
        await Promise.all([loadBlogPosts(), loadDashboard()]);
    } catch (error) {
        notify(error.message, true);
    } finally {
        button.disabled = false;
    }
}

async function performBlogBulkAction(action) {
    const selected = blogState.posts.filter(post => blogState.selected.has(post.slug));
    if (!selected.length) return;
    if (action === "delete" &&
        !window.confirm(`Permanently delete ${selected.length} selected post${selected.length === 1 ? "" : "s"}? This cannot be undone.`)) {
        return;
    }
    const buttons = [...document.querySelectorAll("[data-blog-bulk-action]")];
    buttons.forEach(button => { button.disabled = true; });
    try {
        const results = await Promise.allSettled(selected.map(post => action === "delete"
            ? request(`/admin/blog/${encodeURIComponent(post.slug)}`, { method: "DELETE" })
            : request(`/admin/blog/${encodeURIComponent(post.slug)}`, {
                method: "PUT",
                body: JSON.stringify(blogPayloadFromPost(post, action))
            })));
        const succeeded = results.filter(result => result.status === "fulfilled").length;
        const failures = results.filter(result => result.status === "rejected");
        blogState.selected.clear();
        if (failures.length) {
            const reason = failures[0].reason?.message || "An unexpected error occurred.";
            notify(`${succeeded} completed; ${failures.length} failed. ${reason}`, true);
        } else {
            const message = action === "delete" ? "Deleted" : action === "published" ? "Published" : "Unpublished";
            notify(`${message} ${succeeded} post${succeeded === 1 ? "" : "s"}.`);
        }
        await Promise.all([loadBlogPosts(), loadDashboard()]);
    } finally {
        buttons.forEach(button => { button.disabled = blogState.selected.size === 0; });
    }
}

function slugFromName(value) {
    return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function fillProjectForm(project = {}) {
    const form = document.getElementById("projectForm");
    form.reset();
    document.getElementById("projectSlug").value = project.slug || "";
    document.getElementById("projectUrl").value = project.slug || "";
    document.getElementById("projectUrl").readOnly = Boolean(project.slug);
    document.getElementById("projectName").value = project.name || "";
    document.getElementById("projectCategory").value = project.category || "jaipur";
    document.getElementById("projectLocationLabel").value = project.location_label || "";
    document.getElementById("projectBannerLabel").value = project.banner_label || "";
    document.getElementById("projectLocation").value = project.location || "";
    document.getElementById("projectSummary").value = project.summary || "";
    document.getElementById("projectDescription").value = project.description || "";
    document.getElementById("projectPageTitle").value = project.page_title || "";
    document.getElementById("projectSeoDescription").value = project.seo_description || "";
    document.getElementById("projectCardImage").value = project.card_image || "";
    document.getElementById("projectGallery").value = (project.gallery || []).join("\n");
    document.getElementById("projectLayout").value = project.layout_image || "";
    document.getElementById("projectMap").value = project.map_image || "";
    document.getElementById("projectAmenities").value = (project.amenities || [])
        .map(amenity => `${amenity.label} | ${amenity.icon}`)
        .join("\n");
    document.getElementById("projectVideo").value = project.video_url || "";
    document.getElementById("projectOrder").value = project.sort_order || 0;
    document.getElementById("projectFeatured").checked = Boolean(project.featured);
    document.getElementById("projectPublishStatus").value = project.status || "draft";
    document.getElementById("projectModalTitle").textContent = project.slug ? "Edit project" : "New project";
    document.getElementById("deleteProjectButton").classList.toggle("d-none", !project.slug || project.status === "deleted");

    const preview = document.getElementById("previewProjectButton");
    preview.classList.toggle("d-none", project.status !== "published");
    preview.href = project.page_path || "#";
}

async function openProject(slug) {
    try {
        const { project } = await request(`/admin/projects/${encodeURIComponent(slug)}`);
        fillProjectForm(project);
        modal.show();
    } catch (error) {
        notify(error.message, true);
    }
}

function projectPayload() {
    const amenities = document.getElementById("projectAmenities").value
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean)
        .map(line => {
            const [label, icon = "bi-check-circle"] = line.split("|").map(part => part.trim());
            return { label, icon };
        });
    return {
        slug: document.getElementById("projectUrl").value.trim(),
        name: document.getElementById("projectName").value.trim(),
        category: document.getElementById("projectCategory").value,
        locationLabel: document.getElementById("projectLocationLabel").value.trim(),
        bannerLabel: document.getElementById("projectBannerLabel").value.trim(),
        location: document.getElementById("projectLocation").value.trim(),
        summary: document.getElementById("projectSummary").value.trim(),
        description: document.getElementById("projectDescription").value.trim(),
        pageTitle: document.getElementById("projectPageTitle").value.trim(),
        seoDescription: document.getElementById("projectSeoDescription").value.trim(),
        cardImage: document.getElementById("projectCardImage").value.trim(),
        gallery: document.getElementById("projectGallery").value.split(/\r?\n/).map(line => line.trim()).filter(Boolean),
        layoutImage: document.getElementById("projectLayout").value.trim(),
        mapImage: document.getElementById("projectMap").value.trim(),
        amenities,
        videoUrl: document.getElementById("projectVideo").value.trim(),
        featured: document.getElementById("projectFeatured").checked,
        sortOrder: Number(document.getElementById("projectOrder").value),
        status: document.getElementById("projectPublishStatus").value
    };
}

async function loadPages() {
    const rows = document.getElementById("pageRows");
    tableMessage(rows, 4, "Loading pages...");
    try {
        const { pages } = await request("/admin/pages");
        rows.replaceChildren(...pages.map(page => {
            const row = document.createElement("tr");
            const label = document.createElement("td");
            label.textContent = page.label;
            const path = document.createElement("td");
            path.textContent = page.path;
            const status = document.createElement("td");
            status.append(statusPill(page.status));
            const action = document.createElement("td");
            action.className = "text-end";
            const edit = document.createElement("button");
            edit.className = "btn btn-sm btn-outline-secondary";
            edit.type = "button";
            edit.textContent = "Edit SEO";
            edit.addEventListener("click", () => {
                document.getElementById("pageSlug").value = page.slug;
                document.getElementById("pageFormHeading").textContent = page.label;
                document.getElementById("pageSeoTitle").value = page.seo_title || "";
                document.getElementById("pageSeoDescription").value = page.seo_description || "";
                document.getElementById("pageStatus").value = page.status;
                const contentFields = document.getElementById("pageContentFields");
                contentFields.replaceChildren(...Object.entries(page.content || {}).map(([key, value]) => {
                    const wrapper = document.createElement("div");
                    wrapper.className = "col-12";
                    const label = document.createElement("label");
                    label.className = "form-label";
                    const input = document.createElement("textarea");
                    input.className = "form-control";
                    input.rows = String((value || "").length > 180 ? 4 : 2);
                    input.maxLength = key.toLowerCase().includes("image") ? 500 : 10000;
                    input.value = value;
                    input.dataset.pageContentKey = key;
                    label.textContent = key.replace(/([A-Z])/g, " $1").replace(/^./, letter => letter.toUpperCase());
                    label.htmlFor = `page-content-${key}`;
                    input.id = label.htmlFor;
                    wrapper.append(label, input);
                    return wrapper;
                }));
                document.getElementById("pageForm").classList.remove("d-none");
                document.getElementById("pageForm").scrollIntoView({ behavior: "smooth", block: "start" });
            });
            action.append(edit);
            row.append(label, path, status, action);
            return row;
        }));
        if (!pages.length) tableMessage(rows, 4, "No pages are available.");
    } catch (error) {
        tableMessage(rows, 4, error.message);
    }
}

async function loadSettings() {
    try {
        const { settings } = await request("/admin/settings");
        document.getElementById("officeAddress").value = settings.officeAddress || "";
        document.getElementById("contactPhone").value = settings.phone || "";
        document.getElementById("contactWhatsapp").value = settings.whatsapp || "";
        document.getElementById("contactEmail").value = settings.email || "";
        document.getElementById("businessHours").value = settings.businessHours || "";
    } catch (error) {
        notify(error.message, true);
    }
}

document.querySelectorAll("[data-view]").forEach(button => {
    button.addEventListener("click", () => setView(button.dataset.view));
});

document.getElementById("inquiryStatusFilter").addEventListener("change", () => {
    state.inquiryPage = 1;
    loadInquiries();
});
document.getElementById("inquirySearch").addEventListener("input", () => {
    window.clearTimeout(state.inquirySearchTimer);
    state.inquirySearchTimer = window.setTimeout(() => {
        state.inquiryPage = 1;
        loadInquiries();
    }, 250);
});
document.getElementById("inquiriesPrevious").addEventListener("click", () => {
    state.inquiryPage = Math.max(1, state.inquiryPage - 1);
    loadInquiries();
});
document.getElementById("inquiriesNext").addEventListener("click", () => {
    state.inquiryPage = Math.min(state.inquiryPages, state.inquiryPage + 1);
    loadInquiries();
});
document.getElementById("careerStatusFilter").addEventListener("change", () => {
    state.careerPage = 1;
    loadCareerApplications();
});
document.getElementById("careerSearch").addEventListener("input", () => {
    window.clearTimeout(state.careerSearchTimer);
    state.careerSearchTimer = window.setTimeout(() => {
        state.careerPage = 1;
        loadCareerApplications();
    }, 250);
});
document.getElementById("careersPrevious").addEventListener("click", () => {
    state.careerPage = Math.max(1, state.careerPage - 1);
    loadCareerApplications();
});
document.getElementById("careersNext").addEventListener("click", () => {
    state.careerPage = Math.min(state.careerPages, state.careerPage + 1);
    loadCareerApplications();
});

document.getElementById("loginForm").addEventListener("submit", async event => {
    event.preventDefault();
    const errorElement = document.getElementById("loginError");
    const button = event.currentTarget.querySelector('button[type="submit"]');
    button.disabled = true;
    errorElement.textContent = "";
    try {
        const { admin } = await request("/auth/login", {
            method: "POST",
            body: JSON.stringify({
                email: document.getElementById("loginEmail").value,
                password: document.getElementById("loginPassword").value
            })
        });
        document.getElementById("loginPassword").value = "";
        showAdmin(admin);
        setView("dashboard");
    } catch (error) {
        errorElement.textContent = error.message;
    } finally {
        button.disabled = false;
    }
});

document.getElementById("logoutButton").addEventListener("click", async () => {
    try {
        await request("/auth/logout", { method: "POST" });
    } catch (error) {
        notify(error.message, true);
    } finally {
        showLogin();
    }
});

document.getElementById("newProjectButton").addEventListener("click", () => {
    fillProjectForm();
    modal.show();
});

document.getElementById("newBlogPostButton").addEventListener("click", () => fillBlogForm());
document.getElementById("cancelBlogEditButton").addEventListener("click", () => {
    closeBlogEditor();
});
document.getElementById("blogForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (!event.currentTarget.reportValidity()) return;
    const originalSlug = document.getElementById("blogOriginalSlug").value;
    const status = event.submitter?.dataset.blogSaveStatus ||
        document.getElementById("blogStatusDisplay").value;
    document.getElementById("blogStatus").value = status;
    document.getElementById("blogStatusDisplay").value = status;
    const payload = blogFormPayload(status);
    if (!payload.content.trim()) {
        notify("Add some article content before saving.", true);
        document.getElementById("blogContentEditor").focus();
        return;
    }
    const buttons = [...event.currentTarget.querySelectorAll('button[type="submit"]')];
    buttons.forEach(button => { button.disabled = true; });
    try {
        await request(originalSlug
            ? `/admin/blog/${encodeURIComponent(originalSlug)}`
            : "/admin/blog", {
            method: originalSlug ? "PUT" : "POST",
            body: JSON.stringify(payload)
        });
        closeBlogEditor();
        notify(status === "published" ? "Post published." : "Draft saved.");
        await Promise.all([loadBlogPosts(), loadDashboard()]);
    } catch (error) {
        notify(error.message, true);
    } finally {
        buttons.forEach(button => { button.disabled = false; });
    }
});

document.getElementById("uploadBlogImageButton").addEventListener("click", async event => {
    const file = document.getElementById("blogUpload").files[0];
    if (!file) {
        notify("Choose an image before uploading.", true);
        return;
    }

    const button = event.currentTarget;
    button.disabled = true;
    button.textContent = "Uploading...";
    try {
        const replacePath = document.getElementById("blogReplaceImagePath").value.trim();
        const { image } = await uploadImage(file, replacePath);
        document.getElementById("blogFeaturedImage").value = image.url;
        setBlogImagePreview("blogFeaturedImage", "blogFeaturedImagePreview");
        document.getElementById("blogUpload").value = "";
        notify("Featured image committed to GitHub. It will be served after the Pages deployment completes.");
    } catch (error) {
        notify(error.message, true);
    } finally {
        button.disabled = false;
        button.textContent = "Upload";
    }
});

document.getElementById("deleteBlogImageButton").addEventListener("click", event => {
    deleteImage(document.getElementById("blogDeleteImagePath").value, event.currentTarget);
});

document.querySelectorAll("[data-blog-status]").forEach(button => {
    button.addEventListener("click", () => {
        blogState.status = button.dataset.blogStatus;
        blogState.page = 1;
        renderBlogPosts();
    });
});
document.getElementById("blogSearch").addEventListener("input", event => {
    blogState.query = event.target.value;
    blogState.page = 1;
    renderBlogPosts();
});
document.getElementById("blogCategoryFilter").addEventListener("change", event => {
    blogState.category = event.target.value;
    blogState.page = 1;
    renderBlogPosts();
});
document.getElementById("blogAuthorFilter").addEventListener("change", event => {
    blogState.author = event.target.value;
    blogState.page = 1;
    renderBlogPosts();
});
document.getElementById("blogSort").addEventListener("change", event => {
    blogState.sort = event.target.value;
    blogState.page = 1;
    renderBlogPosts();
});
document.getElementById("blogPageSize").addEventListener("change", event => {
    blogState.pageSize = Number(event.target.value);
    blogState.page = 1;
    renderBlogPosts();
});
document.getElementById("blogPrevious").addEventListener("click", () => {
    blogState.page -= 1;
    renderBlogPosts();
});
document.getElementById("blogNext").addEventListener("click", () => {
    blogState.page += 1;
    renderBlogPosts();
});
document.getElementById("blogSelectPage").addEventListener("change", event => {
    const page = window.BlogAdminUI.paginatePosts(
        getVisibleBlogPosts(),
        blogState.page,
        blogState.pageSize
    );
    page.items.forEach(post => {
        if (event.target.checked) blogState.selected.add(post.slug);
        else blogState.selected.delete(post.slug);
    });
    renderBlogPosts();
});
document.querySelectorAll("[data-blog-bulk-action]").forEach(button => {
    button.addEventListener("click", () => performBlogBulkAction(button.dataset.blogBulkAction));
});

document.getElementById("blogTitle").addEventListener("input", event => {
    if (!document.getElementById("blogOriginalSlug").value && !blogSlugWasEdited) {
        document.getElementById("blogSlug").value =
            window.BlogAdminUI.slugFromTitle(event.target.value);
    }
});
document.getElementById("blogSlug").addEventListener("input", () => {
    blogSlugWasEdited = true;
});
document.getElementById("blogStatusDisplay").addEventListener("change", event => {
    document.getElementById("blogStatus").value = event.target.value;
});

const blogContentEditor = document.getElementById("blogContentEditor");
blogContentEditor.addEventListener("input", () => { blogEditorDirty = true; });
blogContentEditor.addEventListener("keyup", captureBlogEditorSelection);
blogContentEditor.addEventListener("mouseup", captureBlogEditorSelection);
blogContentEditor.addEventListener("paste", event => {
    event.preventDefault();
    const text = event.clipboardData?.getData("text/plain") || "";
    document.execCommand("insertText", false, text);
    blogEditorDirty = true;
});
blogContentEditor.addEventListener("drop", event => {
    event.preventDefault();
    const text = event.dataTransfer?.getData("text/plain") || "";
    document.execCommand("insertText", false, text);
    blogEditorDirty = true;
});
document.querySelectorAll("[data-blog-command]").forEach(button => {
    button.addEventListener("mousedown", event => event.preventDefault());
    button.addEventListener("click", () => {
        restoreBlogEditorSelection();
        blogContentEditor.focus();
        document.execCommand(button.dataset.blogCommand, false, null);
        blogEditorDirty = true;
    });
});
document.getElementById("blogBlockFormat").addEventListener("change", event => {
    restoreBlogEditorSelection();
    blogContentEditor.focus();
    document.execCommand("formatBlock", false, event.target.value);
    blogEditorDirty = true;
});
document.getElementById("blogBlockFormat").addEventListener("mousedown", captureBlogEditorSelection);
document.getElementById("blogAddLinkButton").addEventListener("mousedown", event => {
    event.preventDefault();
    captureBlogEditorSelection();
});
document.getElementById("blogAddLinkButton").addEventListener("click", () => {
    restoreBlogEditorSelection();
    const value = window.prompt("Enter a safe link URL (https, http, mailto, or a site path):");
    if (value === null) return;
    const href = safeBlogHref(value.trim());
    if (!href) {
        notify("Use a safe http, https, mailto, or site-relative URL.", true);
        return;
    }
    blogContentEditor.focus();
    document.execCommand("createLink", false, href);
    blogEditorDirty = true;
});
document.getElementById("blogInsertImageButton").addEventListener("mousedown", event => {
    event.preventDefault();
    captureBlogEditorSelection();
});
document.getElementById("blogInsertImageButton").addEventListener("click", () => {
    captureBlogEditorSelection();
    document.getElementById("blogInlineUpload").click();
});
document.getElementById("blogInlineUpload").addEventListener("change", async event => {
    const file = event.target.files[0];
    if (!file) return;
    event.target.disabled = true;
    try {
        const { image } = await uploadImage(file, "");
        insertBlogImage(image.url);
        notify("Article image uploaded and inserted.");
    } catch (error) {
        notify(error.message, true);
    } finally {
        event.target.value = "";
        event.target.disabled = false;
    }
});
document.getElementById("blogPreviewButton").addEventListener("click", updateBlogPreview);
document.getElementById("closeBlogPreviewButton").addEventListener("click", () => {
    document.getElementById("blogPreview").classList.add("d-none");
});
document.getElementById("blogSeoTitle").addEventListener("input", updateBlogMetadataCounters);
document.getElementById("blogSeoDescription").addEventListener("input", updateBlogMetadataCounters);
document.getElementById("blogFeaturedImage").addEventListener("input", () => {
    setBlogImagePreview("blogFeaturedImage", "blogFeaturedImagePreview");
});
document.getElementById("blogSocialImage").addEventListener("input", () => {
    setBlogImagePreview("blogSocialImage", "blogSocialImagePreview");
});

document.getElementById("projectName").addEventListener("input", event => {
    if (!document.getElementById("projectSlug").value) {
        document.getElementById("projectUrl").value = slugFromName(event.target.value);
    }
});

document.getElementById("projectForm").addEventListener("submit", async event => {
    event.preventDefault();
    const button = document.getElementById("saveProjectButton");
    button.disabled = true;
    button.textContent = "Saving...";
    try {
        const slug = document.getElementById("projectSlug").value;
        const endpoint = slug
            ? `/admin/projects/${encodeURIComponent(slug)}`
            : "/admin/projects";
        const { project } = await request(endpoint, {
            method: slug ? "PUT" : "POST",
            body: JSON.stringify(projectPayload())
        });
        modal.hide();
        notify("Project saved.");
        state.projectPage = 1;
        await Promise.all([loadProjects(), loadDashboard()]);
        if (project.status === "published") {
            document.getElementById("previewProjectButton").href = project.page_path;
        }
    } catch (error) {
        notify(error.message, true);
    } finally {
        button.disabled = false;
        button.textContent = "Save project";
    }
});

document.getElementById("deleteProjectButton").addEventListener("click", async () => {
    const slug = document.getElementById("projectSlug").value;
    if (!slug || !window.confirm("Delete this project from the public portfolio? It can be restored by editing it later.")) return;
    try {
        await request(`/admin/projects/${encodeURIComponent(slug)}`, { method: "DELETE" });
        modal.hide();
        notify("Project deleted from the public portfolio.");
        await Promise.all([loadProjects(), loadDashboard()]);
    } catch (error) {
        notify(error.message, true);
    }
});

document.getElementById("uploadImageButton").addEventListener("click", async event => {
    const file = document.getElementById("projectUpload").files[0];
    if (!file) {
        notify("Choose an image before uploading.", true);
        return;
    }

    const button = event.currentTarget;
    button.disabled = true;
    button.textContent = "Uploading...";
    try {
        const replacePath = document.getElementById("projectReplaceImagePath").value.trim();
        const { image } = await uploadImage(file, replacePath);
        const cardImage = document.getElementById("projectCardImage");
        const gallery = document.getElementById("projectGallery");
        if (!document.getElementById("addUploadToGallery").checked || !cardImage.value) {
            cardImage.value = image.url;
        }
        if (document.getElementById("addUploadToGallery").checked) {
            const paths = gallery.value.split(/\r?\n/).map(path => path.trim()).filter(Boolean);
            paths.push(image.url);
            gallery.value = paths.join("\n");
        }
        document.getElementById("projectUpload").value = "";
        notify("Image committed to GitHub. It will be served after the Pages deployment completes.");
    } catch (error) {
        notify(error.message, true);
    } finally {
        button.disabled = false;
        button.textContent = "Upload image";
    }
});

document.getElementById("deleteProjectImageButton").addEventListener("click", event => {
    deleteImage(document.getElementById("projectDeleteImagePath").value, event.currentTarget);
});

document.getElementById("projectSearch").addEventListener("input", () => {
    window.clearTimeout(state.searchTimer);
    state.searchTimer = window.setTimeout(() => {
        state.projectPage = 1;
        loadProjects();
    }, 250);
});
document.getElementById("projectStatus").addEventListener("change", () => {
    state.projectPage = 1;
    loadProjects();
});
document.getElementById("projectsPrevious").addEventListener("click", () => {
    if (state.projectPage > 1) {
        state.projectPage -= 1;
        loadProjects();
    }
});
document.getElementById("projectsNext").addEventListener("click", () => {
    if (state.projectPage < state.projectPages) {
        state.projectPage += 1;
        loadProjects();
    }
});

document.getElementById("pageForm").addEventListener("submit", async event => {
    event.preventDefault();
    try {
        const slug = document.getElementById("pageSlug").value;
        await request(`/admin/pages/${encodeURIComponent(slug)}`, {
            method: "PUT",
            body: JSON.stringify({
                seoTitle: document.getElementById("pageSeoTitle").value,
                seoDescription: document.getElementById("pageSeoDescription").value,
                status: document.getElementById("pageStatus").value,
                content: Object.fromEntries([...document.querySelectorAll("[data-page-content-key]")]
                    .map(input => [input.dataset.pageContentKey, input.value]))
            })
        });
        notify("Page settings saved.");
        document.getElementById("pageForm").classList.add("d-none");
        await Promise.all([loadPages(), loadDashboard()]);
    } catch (error) {
        notify(error.message, true);
    }
});

document.getElementById("settingsForm").addEventListener("submit", async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
        await request("/admin/settings", {
            method: "PUT",
            body: JSON.stringify({
                officeAddress: document.getElementById("officeAddress").value,
                phone: document.getElementById("contactPhone").value,
                whatsapp: document.getElementById("contactWhatsapp").value,
                email: document.getElementById("contactEmail").value,
                businessHours: document.getElementById("businessHours").value
            })
        });
        notify("Contact details saved.");
    } catch (error) {
        notify(error.message, true);
    } finally {
        button.disabled = false;
    }
});

document.getElementById("sidebarToggle").addEventListener("click", () => {
    document.getElementById("sidebar").classList.toggle("open");
});

request("/auth/session")
    .then(({ admin }) => {
        showAdmin(admin);
        setView("dashboard");
    })
    .catch(() => showLogin());
