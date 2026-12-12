function blogElement(tagName, className, text) {
    const element = document.createElement(tagName);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

function formatBlogDate(value) {
    const date = new Date(`${value}T00:00:00`);
    return Number.isNaN(date.getTime())
        ? value
        : new Intl.DateTimeFormat(undefined, {
            year: "numeric",
            month: "long",
            day: "numeric"
        }).format(date);
}

function blogImagePath(value) {
    return typeof value === "string" &&
        /^\/(?:images|uploads)\/[A-Za-z0-9._/-]+$/.test(value) &&
        !value.includes("..") &&
        !value.includes("//")
        ? value
        : "";
}

function blogHref(value) {
    if (typeof value !== "string" || !value || /[\u0000-\u0020\\]/.test(value)) return "";
    if (value.startsWith("/")) return value.startsWith("//") ? "" : value;
    try {
        const url = new URL(value);
        return ["https:", "http:", "mailto:"].includes(url.protocol) &&
            !url.username &&
            !url.password
            ? value
            : "";
    } catch {
        return "";
    }
}

function addBlogImageFallback(image) {
    image.addEventListener("error", () => {
        if (!image.src.endsWith("/images/logo.png")) image.src = "/images/logo.png";
    });
}

function blogPlainText(post) {
    if (!post.content_document?.children) return String(post.content || "");
    const inlineText = nodes => (nodes || []).map(node => {
        if (node.type === "text") return node.text || "";
        if (node.type === "image") return node.alt || "";
        return inlineText(node.children);
    }).join("");
    return post.content_document.children.map(block => {
        if (block.type === "list") {
            return block.children.map(item => inlineText(item.children)).join("\n");
        }
        return inlineText(block.children) || (block.type === "image" ? block.alt || "" : "");
    }).filter(Boolean).join("\n\n");
}

function blogReadingTime(post) {
    const words = blogPlainText(post).trim().split(/\s+/).filter(Boolean).length;
    return Math.max(1, Math.ceil(words / 225));
}

function createBlogCard(post, { featured = false } = {}) {
    const card = blogElement("article", featured ? "blog-featured-card" : "blog-card");
    const imagePath = blogImagePath(post.featured_image) || "/images/logo.png";
    const imageLink = blogElement("a", featured ? "blog-featured-image" : "blog-card-image");
    imageLink.href = `/blog/${encodeURIComponent(post.slug)}`;
    imageLink.tabIndex = -1;
    imageLink.setAttribute("aria-hidden", "true");
    const image = blogElement("img");
    image.src = imagePath;
    image.alt = "";
    image.loading = featured ? "eager" : "lazy";
    addBlogImageFallback(image);
    imageLink.append(image);

    const body = blogElement("div", featured ? "blog-featured-copy" : "blog-card-body");
    const category = blogElement("a", "blog-card-category", post.category || "Property insights");
    category.href = `/blog?category=${encodeURIComponent(post.category || "")}`;
    if (featured) body.append(blogElement("p", "blog-featured-eyebrow", "FEATURED ARTICLE"));
    body.append(category);
    const title = blogElement("h2", "", post.title);
    const titleLink = blogElement("a", "", post.title);
    titleLink.href = `/blog/${encodeURIComponent(post.slug)}`;
    title.replaceChildren(titleLink);
    body.append(title);
    if (featured) {
        body.append(blogElement("p", "blog-card-excerpt", post.excerpt));
    } else {
        body.append(blogElement("p", "blog-card-excerpt", post.excerpt));
    }

    const byline = blogElement("div", "blog-card-byline");
    byline.append(
        blogElement("span", "", featured ? `By ${post.author || "Raj Real Estate"}` : post.author || "Raj Real Estate")
    );
    const date = blogElement("time", "", formatBlogDate(post.published_at));
    date.dateTime = post.published_at;
    byline.append(date);
    if (featured) byline.append(blogElement("span", "", `${blogReadingTime(post)} min read`));
    body.append(byline);

    const link = blogElement("a", "blog-card-link", featured ? "Read featured article" : "Read article");
    link.href = `/blog/${encodeURIComponent(post.slug)}`;
    link.setAttribute("aria-label", `Read article: ${post.title}`);
    link.append(blogElement("span", "", "→"));
    body.append(link);
    card.append(imageLink, body);
    return card;
}

const blogListingState = {
    posts: [],
    query: "",
    category: "all",
    tag: "",
    page: 1,
    pageSize: 6
};

function matchingBlogPosts() {
    const query = blogListingState.query.trim().toLocaleLowerCase();
    return blogListingState.posts.filter(post => {
        if (blogListingState.category !== "all" &&
            post.category !== blogListingState.category) return false;
        if (blogListingState.tag &&
            !(post.tags || []).some(tag => tag.toLocaleLowerCase() === blogListingState.tag.toLocaleLowerCase())) {
            return false;
        }
        if (!query) return true;
        const searchable = [
            post.title,
            post.excerpt,
            post.category,
            post.author,
            post.content,
            ...(Array.isArray(post.tags) ? post.tags : [])
        ].join(" ").toLocaleLowerCase();
        return searchable.includes(query);
    });
}

function renderBlogCategoryFilters() {
    const filters = document.getElementById("blogCategoryFilters");
    const categories = [...new Set(blogListingState.posts.map(post => post.category).filter(Boolean))]
        .sort((left, right) => left.localeCompare(right));
    const buttons = ["all", ...categories].map(category => {
        const label = category === "all" ? "All topics" : category;
        const button = blogElement("button", "blog-category-filter", label);
        button.type = "button";
        button.dataset.blogCategory = category;
        button.setAttribute("aria-pressed", String(blogListingState.category === category));
        if (blogListingState.category === category) button.classList.add("active");
        button.addEventListener("click", () => {
            blogListingState.category = category;
            blogListingState.tag = "";
            blogListingState.page = 1;
            renderBlogListing();
        });
        return button;
    });
    filters.replaceChildren(...buttons);
}

function renderBlogPagination(total, page) {
    const pagination = document.getElementById("blogPagination");
    const totalPages = Math.max(1, Math.ceil(total / blogListingState.pageSize));
    const start = total ? (page - 1) * blogListingState.pageSize + 1 : 0;
    const end = Math.min(page * blogListingState.pageSize, total);
    document.getElementById("blogPageLabel").textContent =
        total ? `${start}–${end} of ${total}` : "No results";
    document.getElementById("blogPrevious").disabled = page <= 1;
    document.getElementById("blogNext").disabled = page >= totalPages;
    pagination.classList.toggle("d-none", total <= blogListingState.pageSize);
}

function renderBlogListing() {
    const list = document.getElementById("blogPostList");
    const featuredSection = document.getElementById("blogFeaturedPost");
    const matched = matchingBlogPosts();
    const hasFilters = Boolean(
        blogListingState.query.trim() ||
        blogListingState.category !== "all" ||
        blogListingState.tag
    );
    featuredSection.replaceChildren();
    if (!hasFilters && blogListingState.posts.length) {
        featuredSection.append(createBlogCard(blogListingState.posts[0], { featured: true }));
    }

    const results = hasFilters
        ? matched
        : matched.slice(blogListingState.posts.length ? 1 : 0);
    const totalPages = Math.max(1, Math.ceil(results.length / blogListingState.pageSize));
    blogListingState.page = Math.min(Math.max(1, blogListingState.page), totalPages);
    const start = (blogListingState.page - 1) * blogListingState.pageSize;
    const pagePosts = results.slice(start, start + blogListingState.pageSize);
    const resultLabel = document.getElementById("blogResultCount");
    resultLabel.textContent = `${matched.length} ${matched.length === 1 ? "article" : "articles"}`;
    if (!pagePosts.length) {
        list.replaceChildren(blogElement(
            "p",
            "blog-empty",
            blogListingState.posts.length
                ? "No articles match your search. Try another topic or keyword."
                : "No articles have been published yet."
        ));
    } else {
        list.replaceChildren(...pagePosts.map(post => createBlogCard(post)));
    }
    renderBlogCategoryFilters();
    renderBlogPagination(results.length, blogListingState.page);
}

async function loadBlogListing() {
    const list = document.getElementById("blogPostList");
    const params = new URLSearchParams(window.location.search);
    blogListingState.category = params.get("category") || "all";
    blogListingState.tag = params.get("tag") || "";
    blogListingState.query = params.get("q") || "";
    document.getElementById("blogSearch").value = blogListingState.query;
    try {
        const response = await fetch("/api/cms/public/blog");
        if (!response.ok) throw new Error("Published articles are temporarily unavailable.");
        const { posts } = await response.json();
        if (!Array.isArray(posts)) throw new Error("The Blog service returned an invalid response.");
        blogListingState.posts = posts;
        renderBlogListing();
    } catch (error) {
        if (!list.children.length) {
            list.replaceChildren(blogElement("p", "blog-empty", error.message));
        }
        document.getElementById("blogResultCount").textContent =
            "Search is unavailable; showing the published articles already on this page.";
        return;
    }
    document.getElementById("blogSearch").addEventListener("input", event => {
        blogListingState.query = event.target.value;
        blogListingState.page = 1;
        renderBlogListing();
    });
    document.getElementById("blogPrevious").addEventListener("click", () => {
        blogListingState.page = Math.max(1, blogListingState.page - 1);
        renderBlogListing();
    });
    document.getElementById("blogNext").addEventListener("click", () => {
        blogListingState.page += 1;
        renderBlogListing();
    });
}

function blogHeadingText(children) {
    return (children || []).map(node =>
        node.type === "text" ? node.text || "" : blogHeadingText(node.children)
    ).join("");
}

function blogHeadingId(text, used) {
    const base = text.toLocaleLowerCase()
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "section";
    const count = (used.get(base) || 0) + 1;
    used.set(base, count);
    return count === 1 ? base : `${base}-${count}`;
}

function createBlogInline(nodes) {
    const fragment = document.createDocumentFragment();
    (nodes || []).forEach(item => {
        if (item.type !== "text") return;
        let content = document.createTextNode(item.text || "");
        (Array.isArray(item.marks) ? item.marks : []).forEach(mark => {
            const tag = { bold: "strong", italic: "em", underline: "u", strike: "s" }[mark];
            if (!tag) return;
            const wrapper = document.createElement(tag);
            wrapper.append(content);
            content = wrapper;
        });
        const href = blogHref(item.href);
        if (href) {
            const link = document.createElement("a");
            link.href = href;
            link.rel = "noopener noreferrer";
            link.append(content);
            content = link;
        }
        fragment.append(content);
    });
    return fragment;
}

function createBlogContent(post) {
    const wrapper = blogElement("div", "blog-article-copy");
    const contentDocument = post.content_document;
    if (!contentDocument?.children) {
        for (const paragraph of String(post.content || "")
            .split(/\r?\n\s*\r?\n/)
            .map(text => text.trim())
            .filter(Boolean)) {
            const element = blogElement("p", "", paragraph);
            wrapper.append(element);
        }
        return { wrapper, headings: [] };
    }

    const usedIds = new Map();
    const headings = [];
    contentDocument.children.forEach(block => {
        let element;
        if (block.type === "paragraph" || block.type === "blockquote") {
            element = document.createElement(block.type === "paragraph" ? "p" : "blockquote");
            element.append(createBlogInline(block.children));
        } else if (block.type === "heading") {
            const text = blogHeadingText(block.children);
            const id = blogHeadingId(text, usedIds);
            const level = block.level === 3 ? 3 : 2;
            element = document.createElement(`h${level}`);
            element.id = id;
            element.append(createBlogInline(block.children));
            headings.push({ id, level, text });
        } else if (block.type === "list") {
            element = document.createElement(block.ordered ? "ol" : "ul");
            (block.children || []).forEach(item => {
                const listItem = document.createElement("li");
                listItem.append(createBlogInline(item.children));
                element.append(listItem);
            });
        } else if (block.type === "image" && blogImagePath(block.src)) {
            const figure = document.createElement("figure");
            figure.className = "blog-content-figure";
            const image = document.createElement("img");
            image.className = "blog-rich-image";
            image.src = block.src;
            image.alt = block.alt || "";
            image.loading = "lazy";
            addBlogImageFallback(image);
            figure.append(image);
            element = figure;
        }
        if (element) wrapper.append(element);
    });
    return { wrapper, headings };
}

function createBlogTableOfContents(headings) {
    if (!headings.length) return null;
    const aside = blogElement("aside", "blog-toc");
    aside.setAttribute("aria-label", "Article contents");
    aside.append(blogElement("p", "blog-toc-title", "In this article"));
    const nav = document.createElement("nav");
    const list = document.createElement("ol");
    headings.forEach(heading => {
        const item = document.createElement("li");
        if (heading.level === 3) item.className = "blog-toc-subitem";
        const link = blogElement("a", "", heading.text);
        link.href = `#${heading.id}`;
        item.append(link);
        list.append(item);
    });
    nav.append(list);
    aside.append(nav);
    return aside;
}

function blogCanonical(post) {
    try {
        const canonical = new URL(post.canonical_url);
        if (canonical.protocol === "https:" &&
            !canonical.username &&
            !canonical.password &&
            canonical.pathname.startsWith("/blog/")) {
            return canonical.href;
        }
    } catch {
        // Use the stable production URL for blank or invalid metadata.
    }
    return `https://rajrealestate.co/blog/${encodeURIComponent(post.slug)}`;
}

function blogArticleSchema(post, metadata) {
    const words = blogPlainText(post).trim().split(/\s+/).filter(Boolean).length;
    const schema = {
        "@context": "https://schema.org",
        "@type": "Article",
        headline: post.title,
        description: metadata.description,
        image: metadata.image,
        datePublished: post.published_at,
        mainEntityOfPage: metadata.canonical,
        articleSection: post.category || undefined,
        keywords: Array.isArray(post.tags) ? post.tags : undefined,
        wordCount: words,
        author: { "@type": "Person", name: post.author || "Raj Real Estate" },
        publisher: {
            "@type": "Organization",
            name: "Raj Real Estate",
            logo: { "@type": "ImageObject", url: "https://rajrealestate.co/images/logo.png" }
        }
    };
    if (post.updated_at) schema.dateModified = post.updated_at;
    return schema;
}

function updateBlogMetadata(post) {
    const seoTitle = post.seo_title || post.title;
    const description = post.seo_description || post.excerpt;
    const socialTitle = post.social_title || seoTitle;
    const socialDescription = post.social_description || description;
    const imagePath = blogImagePath(post.social_image) ||
        blogImagePath(post.featured_image) ||
        "/images/logo.png";
    const metadata = {
        title: seoTitle,
        description,
        socialTitle,
        socialDescription,
        canonical: blogCanonical(post),
        image: new URL(imagePath, "https://rajrealestate.co").href
    };
    document.title = `${metadata.title} | Raj Real Estate`;
    const setMeta = (id, value) => {
        const element = document.getElementById(id);
        if (element) element.content = value;
    };
    setMeta("blogMetaDescription", metadata.description);
    setMeta("blogMetaOgTitle", metadata.socialTitle);
    setMeta("blogMetaOgDescription", metadata.socialDescription);
    setMeta("blogMetaOgUrl", metadata.canonical);
    setMeta("blogMetaOgImage", metadata.image);
    setMeta("blogMetaTwitterTitle", metadata.socialTitle);
    setMeta("blogMetaTwitterDescription", metadata.socialDescription);
    setMeta("blogMetaTwitterImage", metadata.image);
    const canonical = document.getElementById("blogMetaCanonical");
    if (canonical) canonical.href = metadata.canonical;
    const structuredData = document.getElementById("blogArticleStructuredData");
    if (structuredData) {
        structuredData.textContent = JSON.stringify(blogArticleSchema(post, metadata))
            .replace(/</g, "\\u003c")
            .replace(/>/g, "\\u003e")
            .replace(/&/g, "\\u0026");
    }
    return metadata;
}

function createBlogRelatedPosts(posts, post) {
    const currentTags = new Set((post.tags || []).map(tag => tag.toLocaleLowerCase()));
    return posts.map(candidate => ({
        candidate,
        score: (candidate.category && candidate.category === post.category ? 2 : 0) +
            (candidate.tags || []).reduce((count, tag) =>
                count + (currentTags.has(tag.toLocaleLowerCase()) ? 1 : 0), 0)
    })).filter(entry => entry.candidate.slug !== post.slug)
        .sort((left, right) =>
            right.score - left.score ||
            String(right.candidate.published_at).localeCompare(String(left.candidate.published_at))
        )
        .slice(0, 3)
        .map(entry => entry.candidate);
}

function createBlogArticle(post, relatedPosts = []) {
    const article = blogElement("article", "blog-article-content");
    const back = blogElement("a", "blog-back-link", "← All articles");
    back.href = "/blog";
    article.append(back);

    const header = blogElement("header", "blog-article-header");
    const category = blogElement("a", "blog-card-category", post.category || "Property insights");
    category.href = `/blog?category=${encodeURIComponent(post.category || "")}`;
    const title = blogElement("h1", "blog-article-title", post.title);
    const excerpt = blogElement("p", "blog-article-excerpt", post.excerpt);
    const byline = blogElement("div", "blog-article-byline");
    const avatar = blogElement("span", "blog-author-avatar",
        (post.author || "R").trim().slice(0, 1).toUpperCase());
    avatar.setAttribute("aria-hidden", "true");
    byline.append(avatar);
    byline.append(blogElement("span", "blog-article-author", `By ${post.author || "Raj Real Estate"}`));
    const date = blogElement("time", "", formatBlogDate(post.published_at));
    date.dateTime = post.published_at;
    byline.append(date, blogElement("span", "", `${blogReadingTime(post)} min read`));
    header.append(category, title, excerpt, byline);
    article.append(header);

    const imagePath = blogImagePath(post.featured_image) || "/images/logo.png";
    const figure = blogElement("figure", "blog-article-featured");
    const image = blogElement("img");
    image.src = imagePath;
    image.alt = post.title;
    image.fetchPriority = "high";
    addBlogImageFallback(image);
    figure.append(image);
    article.append(figure);

    const { wrapper: copy, headings } = createBlogContent(post);
    const layout = blogElement("div", "blog-article-layout");
    const toc = createBlogTableOfContents(headings);
    if (toc) layout.append(toc);
    else layout.classList.add("blog-article-layout-no-toc");
    layout.append(copy);
    article.append(layout);

    if (post.tags?.length) {
        const tags = blogElement("div", "blog-article-tags");
        tags.setAttribute("aria-label", "Article tags");
        post.tags.forEach(tag => {
            const link = blogElement("a", "", tag);
            link.href = `/blog?tag=${encodeURIComponent(tag)}`;
            tags.append(link);
        });
        article.append(tags);
    }

    if (relatedPosts.length) {
        const related = blogElement("section", "blog-related");
        related.setAttribute("aria-labelledby", "blogRelatedHeading");
        const heading = blogElement("div", "blog-related-heading");
        heading.append(
            blogElement("p", "blog-eyebrow", "KEEP EXPLORING"),
            blogElement("h2", "", "Related articles")
        );
        heading.querySelector("h2").id = "blogRelatedHeading";
        const grid = blogElement("div", "blog-related-grid");
        relatedPosts.forEach(candidate => grid.append(createBlogCard(candidate)));
        related.append(heading, grid);
        article.append(related);
    }
    return article;
}

async function loadBlogArticle() {
    const article = document.getElementById("blogArticle");
    if (article.dataset.blogRendered === "true") return;
    const slug = new URLSearchParams(window.location.search).get("slug") ||
        window.location.pathname.match(/^\/blog\/([a-z0-9-]+)$/i)?.[1];
    if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug)) {
        article.replaceChildren(blogElement("p", "blog-empty", "This article could not be found."));
        return;
    }
    try {
        const response = await fetch(`/api/cms/public/blog/${encodeURIComponent(slug)}`);
        if (!response.ok) throw new Error("This article could not be found.");
        const { post } = await response.json();
        let relatedPosts = [];
        try {
            const listingResponse = await fetch("/api/cms/public/blog");
            if (listingResponse.ok) {
                const listing = await listingResponse.json();
                if (Array.isArray(listing.posts)) relatedPosts = createBlogRelatedPosts(listing.posts, post);
            }
        } catch {
            relatedPosts = [];
        }
        updateBlogMetadata(post);
        article.replaceWith(createBlogArticle(post, relatedPosts));
    } catch (error) {
        article.replaceChildren(blogElement("p", "blog-empty", error.message));
    }
}

document.addEventListener("DOMContentLoaded", () => {
    if (document.body.hasAttribute("data-cms-blog-list")) loadBlogListing();
    if (document.body.hasAttribute("data-cms-blog-article")) loadBlogArticle();
});
