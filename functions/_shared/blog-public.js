const BLOG_ORIGIN = "https://rajrealestate.co";

export function escapeBlogHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

export function publicBlogImagePath(value) {
    return typeof value === "string" &&
        /^\/(?:images|uploads)\/[A-Za-z0-9._/-]+$/.test(value) &&
        !value.includes("..") &&
        !value.includes("//")
        ? value
        : "";
}

export function blogPostFromRow(row) {
    return {
        ...row,
        tags: JSON.parse(row.tags_json || "[]"),
        content_document: row.content_json ? JSON.parse(row.content_json) : null,
        featured_image: publicBlogImagePath(row.featured_image),
        social_image: publicBlogImagePath(row.social_image || "")
    };
}

function safeCanonicalUrl(post) {
    try {
        const url = new URL(post.canonical_url);
        if (url.protocol === "https:" &&
            !url.username &&
            !url.password &&
            url.pathname.startsWith("/blog/")) {
            return url.href;
        }
    } catch {
        // Fall back to the stable production URL for invalid legacy values.
    }
    return `${BLOG_ORIGIN}/blog/${encodeURIComponent(post.slug)}`;
}

function blogMetadata(post) {
    const title = `${post.seo_title || post.title} | Raj Real Estate`;
    const description = post.seo_description || post.excerpt;
    const socialTitle = post.social_title || post.seo_title || post.title;
    const socialDescription = post.social_description || description;
    const imagePath = publicBlogImagePath(post.social_image) ||
        publicBlogImagePath(post.featured_image) ||
        "/images/logo.png";
    return {
        title,
        description,
        socialTitle,
        socialDescription,
        canonical: safeCanonicalUrl(post),
        image: new URL(imagePath, BLOG_ORIGIN).href
    };
}

function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function replaceMetaContent(html, id, value) {
    const expression = new RegExp(
        `(<meta\\b(?=[^>]*\\bid="${escapeRegex(id)}")[^>]*\\bcontent=")[^"]*(")`,
        "i"
    );
    return html.replace(expression, (_match, prefix, suffix) =>
        `${prefix}${escapeBlogHtml(value)}${suffix}`
    );
}

function replaceElementText(html, id, value) {
    const expression = new RegExp(
        `<([a-z][\\w:-]*)\\b(?=[^>]*\\bid="${escapeRegex(id)}")[^>]*>`,
        "i"
    );
    const match = expression.exec(html);
    if (!match) return html;
    const closingTag = `</${match[1]}>`;
    const contentStart = match.index + match[0].length;
    const contentEnd = html.indexOf(closingTag, contentStart);
    if (contentEnd < 0) return html;
    return html.slice(0, contentStart) +
        value +
        html.slice(contentEnd);
}

function replaceMarkerContent(html, marker, content) {
    const expression = new RegExp(
        `(<!--${escapeRegex(marker)}_START-->)[\\s\\S]*?(<!--${escapeRegex(marker)}_END-->)`
    );
    return html.replace(expression, (_match, start, end) => `${start}${content}${end}`);
}

function jsonForHtml(value) {
    return JSON.stringify(value)
        .replace(/</g, "\\u003c")
        .replace(/>/g, "\\u003e")
        .replace(/&/g, "\\u0026")
        .replace(/\u2028/g, "\\u2028")
        .replace(/\u2029/g, "\\u2029");
}

function setStructuredData(html, id, schema) {
    return replaceElementText(html, id, jsonForHtml(schema));
}

function setBlogMetadata(html, values) {
    html = replaceElementText(html, "blogMetaTitle", escapeBlogHtml(values.title));
    html = replaceMetaContent(html, "blogMetaDescription", values.description);
    html = html.replace(
        /(<link\b(?=[^>]*\bid="blogMetaCanonical")[^>]*\bhref=")[^"]*(")/i,
        (_match, prefix, suffix) => `${prefix}${escapeBlogHtml(values.canonical)}${suffix}`
    );
    html = replaceMetaContent(html, "blogMetaOgTitle", values.socialTitle);
    html = replaceMetaContent(html, "blogMetaOgDescription", values.socialDescription);
    html = replaceMetaContent(html, "blogMetaOgUrl", values.canonical);
    html = replaceMetaContent(html, "blogMetaOgImage", values.image);
    html = replaceMetaContent(html, "blogMetaTwitterTitle", values.socialTitle);
    html = replaceMetaContent(html, "blogMetaTwitterDescription", values.socialDescription);
    html = replaceMetaContent(html, "blogMetaTwitterImage", values.image);
    return html;
}

function formatBlogDate(value) {
    const date = new Date(`${value}T00:00:00`);
    return Number.isNaN(date.getTime())
        ? String(value || "")
        : new Intl.DateTimeFormat("en-IN", {
            year: "numeric",
            month: "long",
            day: "numeric"
        }).format(date);
}

function postPlainText(post) {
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

function readingTime(post) {
    const words = postPlainText(post).trim().split(/\s+/).filter(Boolean).length;
    return Math.max(1, Math.ceil(words / 225));
}

function safeBlogHref(value) {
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

function headingText(children) {
    return (children || []).map(node =>
        node.type === "text" ? node.text || "" : headingText(node.children)
    ).join("");
}

function headingId(value, used) {
    const base = value.toLocaleLowerCase()
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "section";
    const count = (used.get(base) || 0) + 1;
    used.set(base, count);
    return count === 1 ? base : `${base}-${count}`;
}

function blogHeadings(post) {
    const blocks = post.content_document?.children || [];
    const used = new Map();
    return blocks.flatMap((block, index) => {
        if (block.type !== "heading") return [];
        return [{
            index,
            level: block.level === 3 ? 3 : 2,
            id: headingId(headingText(block.children), used),
            text: headingText(block.children)
        }];
    });
}

function renderInline(nodes) {
    return (nodes || []).map(node => {
        if (node.type !== "text") return "";
        let content = escapeBlogHtml(node.text || "");
        const marks = Array.isArray(node.marks) ? node.marks : [];
        for (const [mark, tag] of [
            ["bold", "strong"],
            ["italic", "em"],
            ["underline", "u"],
            ["strike", "s"]
        ]) {
            if (marks.includes(mark)) content = `<${tag}>${content}</${tag}>`;
        }
        const href = safeBlogHref(node.href);
        return href
            ? `<a href="${escapeBlogHtml(href)}" rel="noopener noreferrer">${content}</a>`
            : content;
    }).join("");
}

function renderImage(src, alt, className = "blog-rich-image") {
    const imagePath = publicBlogImagePath(src);
    if (!imagePath) return "";
    return `<figure class="blog-content-figure"><img class="${className}" src="${escapeBlogHtml(imagePath)}" alt="${escapeBlogHtml(alt || "")}" loading="lazy"></figure>`;
}

function renderContentDocument(post, headings) {
    const document = post.content_document;
    if (!document?.children) {
        return String(post.content || "")
            .split(/\r?\n\s*\r?\n/)
            .map(text => text.trim())
            .filter(Boolean)
            .map(text => `<p>${escapeBlogHtml(text)}</p>`)
            .join("");
    }

    const headingByIndex = new Map(headings.map(heading => [heading.index, heading]));
    return document.children.map((block, index) => {
        if (block.type === "paragraph") return `<p>${renderInline(block.children)}</p>`;
        if (block.type === "blockquote") return `<blockquote>${renderInline(block.children)}</blockquote>`;
        if (block.type === "heading") {
            const heading = headingByIndex.get(index);
            const level = block.level === 3 ? 3 : 2;
            return `<h${level} id="${escapeBlogHtml(heading?.id || "section")}">${renderInline(block.children)}</h${level}>`;
        }
        if (block.type === "list") {
            const tag = block.ordered ? "ol" : "ul";
            const items = (block.children || []).map(item =>
                `<li>${renderInline(item.children)}</li>`
            ).join("");
            return `<${tag}>${items}</${tag}>`;
        }
        if (block.type === "image") {
            return renderImage(block.src, block.alt);
        }
        return "";
    }).join("");
}

function renderTableOfContents(headings) {
    if (!headings.length) return "";
    const links = headings.map(heading => {
        const className = heading.level === 3 ? "blog-toc-subitem" : "";
        return `<li class="${className}"><a href="#${escapeBlogHtml(heading.id)}">${escapeBlogHtml(heading.text)}</a></li>`;
    }).join("");
    return `<aside class="blog-toc" aria-label="Article contents"><p class="blog-toc-title">In this article</p><nav><ol>${links}</ol></nav></aside>`;
}

function renderBlogCard(post, { featured = false } = {}) {
    const image = publicBlogImagePath(post.featured_image) || "/images/logo.png";
    const date = escapeBlogHtml(formatBlogDate(post.published_at));
    const author = escapeBlogHtml(post.author || "Raj Real Estate");
    const title = escapeBlogHtml(post.title);
    const excerpt = escapeBlogHtml(post.excerpt);
    const category = escapeBlogHtml(post.category || "Property insights");
    const href = `/blog/${encodeURIComponent(post.slug)}`;
    const time = readingTime(post);
    if (featured) {
        return `<article class="blog-featured-card"><a class="blog-featured-image" href="${href}" tabindex="-1" aria-hidden="true"><img src="${escapeBlogHtml(image)}" alt="" loading="eager"></a><div class="blog-featured-copy"><span class="blog-card-category">${category}</span><p class="blog-featured-eyebrow">FEATURED ARTICLE</p><h2><a href="${href}">${title}</a></h2><p class="blog-card-excerpt">${excerpt}</p><div class="blog-card-byline"><span>By ${author}</span><time datetime="${escapeBlogHtml(post.published_at)}">${date}</time><span>${time} min read</span></div><a class="blog-card-link" href="${href}">Read featured article <span aria-hidden="true">→</span></a></div></article>`;
    }
    return `<article class="blog-card"><a class="blog-card-image" href="${href}" tabindex="-1" aria-hidden="true"><img src="${escapeBlogHtml(image)}" alt="" loading="lazy"></a><div class="blog-card-body"><span class="blog-card-category">${category}</span><h2><a href="${href}">${title}</a></h2><p class="blog-card-excerpt">${excerpt}</p><div class="blog-card-byline"><span>${author}</span><time datetime="${escapeBlogHtml(post.published_at)}">${date}</time></div><a class="blog-card-link" href="${href}">Read article <span aria-hidden="true">→</span></a></div></article>`;
}

function articleSchema(post, metadata) {
    const plainText = postPlainText(post);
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
        wordCount: plainText.trim().split(/\s+/).filter(Boolean).length,
        author: {
            "@type": "Person",
            name: post.author || "Raj Real Estate"
        },
        publisher: {
            "@type": "Organization",
            name: "Raj Real Estate",
            logo: {
                "@type": "ImageObject",
                url: `${BLOG_ORIGIN}/images/logo.png`
            }
        }
    };
    if (post.updated_at) schema.dateModified = post.updated_at;
    return schema;
}

export function renderBlogArticlePage(template, postRow, relatedRows = []) {
    const post = blogPostFromRow(postRow);
    const metadata = blogMetadata(post);
    const headings = blogHeadings(post);
    const related = relatedRows
        .map(blogPostFromRow)
        .filter(item => item.slug !== post.slug)
        .slice(0, 3);
    const tags = Array.isArray(post.tags) ? post.tags : [];
    const content = renderContentDocument(post, headings);
    const toc = renderTableOfContents(headings);
    const relatedSection = related.length
        ? `<section class="blog-related" aria-labelledby="blogRelatedHeading"><div class="blog-related-heading"><p class="blog-eyebrow">KEEP EXPLORING</p><h2 id="blogRelatedHeading">Related articles</h2></div><div class="blog-related-grid">${related.map(item => renderBlogCard(item)).join("")}</div></section>`
        : "";
    const image = publicBlogImagePath(post.featured_image) || "/images/logo.png";
    const layoutClass = headings.length
        ? "blog-article-layout"
        : "blog-article-layout blog-article-layout-no-toc";
    const article = `<article class="blog-article-content"><a class="blog-back-link" href="/blog"><span aria-hidden="true">←</span> All articles</a><header class="blog-article-header"><a class="blog-card-category" href="/blog?category=${encodeURIComponent(post.category || "")}">${escapeBlogHtml(post.category || "Property insights")}</a><h1 class="blog-article-title">${escapeBlogHtml(post.title)}</h1><p class="blog-article-excerpt">${escapeBlogHtml(post.excerpt)}</p><div class="blog-article-byline"><span class="blog-author-avatar" aria-hidden="true">${escapeBlogHtml((post.author || "R").trim().slice(0, 1).toUpperCase())}</span><span class="blog-article-author">By <strong>${escapeBlogHtml(post.author || "Raj Real Estate")}</strong></span><time datetime="${escapeBlogHtml(post.published_at)}">${escapeBlogHtml(formatBlogDate(post.published_at))}</time><span>${readingTime(post)} min read</span></div></header><figure class="blog-article-featured"><img src="${escapeBlogHtml(image)}" alt="${escapeBlogHtml(post.title)}" fetchpriority="high"></figure><div class="${layoutClass}">${toc}<div class="blog-article-copy" id="blogArticleCopy">${content}</div></div>${tags.length ? `<div class="blog-article-tags" aria-label="Article tags">${tags.map(tag => `<a href="/blog?tag=${encodeURIComponent(tag)}">${escapeBlogHtml(tag)}</a>`).join("")}</div>` : ""}${relatedSection}</article>`;

    let html = setBlogMetadata(template, metadata);
    html = replaceMarkerContent(html, "BLOG_ARTICLE_CONTENT", article);
    html = setStructuredData(html, "blogArticleStructuredData", articleSchema(post, metadata));
    return html.replace(
        /(<[^>]*\bid="blogArticle"[^>]*\bdata-blog-rendered=")false"/i,
        (_match, prefix) => `${prefix}true"`
    );
}

export function renderBlogListingPage(template, postRows) {
    const posts = postRows.map(blogPostFromRow);
    const title = "Real Estate Insights | Raj Real Estate";
    const description = "Practical real estate investment and home-buying insights from Raj Real Estate.";
    const canonical = `${BLOG_ORIGIN}/blog`;
    const values = {
        title,
        description,
        socialTitle: title,
        socialDescription: description,
        canonical,
        image: `${BLOG_ORIGIN}/images/logo.png`
    };
    const featured = posts[0];
    const categories = [...new Set(posts.map(post => post.category).filter(Boolean))]
        .sort((left, right) => left.localeCompare(right));
    const categoryButtons = `<button class="blog-category-filter active" type="button" data-blog-category="all" aria-pressed="true">All topics</button>${categories.map(category =>
        `<button class="blog-category-filter" type="button" data-blog-category="${escapeBlogHtml(category)}" aria-pressed="false">${escapeBlogHtml(category)}</button>`
    ).join("")}`;
    const cards = posts.slice(featured ? 1 : 0).map(post => renderBlogCard(post)).join("");
    const featuredHtml = featured
        ? renderBlogCard(featured, { featured: true })
        : '<p class="blog-empty">No articles have been published yet.</p>';
    let html = setBlogMetadata(template, values);
    html = replaceMarkerContent(html, "BLOG_FEATURED_CONTENT", featuredHtml);
    html = replaceMarkerContent(html, "BLOG_CATEGORY_CONTENT", categoryButtons);
    html = replaceMarkerContent(
        html,
        "BLOG_POST_CONTENT",
        cards || (featured ? '<p class="blog-empty blog-empty-filter">More articles are coming soon.</p>' : "")
    );
    html = replaceElementText(html, "blogResultCount", `${posts.length} articles`);
    html = setStructuredData(html, "blogListingStructuredData", {
        "@context": "https://schema.org",
        "@type": "Blog",
        name: title,
        url: canonical,
        publisher: {
            "@type": "Organization",
            name: "Raj Real Estate",
            url: BLOG_ORIGIN
        }
    });
    return html;
}

export function relatedBlogPosts(posts, post) {
    const tags = new Set(Array.isArray(post.tags) ? post.tags.map(tag => tag.toLocaleLowerCase()) : []);
    return posts.map(blogPostFromRow).map(candidate => ({
        candidate,
        score: (candidate.category && candidate.category === post.category ? 2 : 0) +
            (Array.isArray(candidate.tags)
                ? candidate.tags.reduce((sum, tag) => sum + (tags.has(tag.toLocaleLowerCase()) ? 1 : 0), 0)
                : 0)
    })).filter(entry => entry.candidate.slug !== post.slug)
        .sort((left, right) =>
            right.score - left.score ||
            String(right.candidate.published_at).localeCompare(String(left.candidate.published_at))
        )
        .slice(0, 3)
        .map(entry => entry.candidate);
}
