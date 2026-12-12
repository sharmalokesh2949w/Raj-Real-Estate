(() => {
    function filterAndSortPosts(posts, filters) {
        const query = filters.query.trim().toLocaleLowerCase();
        const filtered = posts.filter(post => {
            if (filters.status !== "all" && post.status !== filters.status) return false;
            if (filters.category !== "all" && post.category !== filters.category) return false;
            if (filters.author !== "all" && post.author !== filters.author) return false;
            if (filters.from && post.published_at < filters.from) return false;
            if (filters.to && post.published_at > filters.to) return false;
            if (!query) return true;
            const searchable = [
                post.title,
                post.slug,
                post.excerpt,
                post.content,
                post.category,
                post.author,
                ...(Array.isArray(post.tags) ? post.tags : [])
            ].join(" ").toLocaleLowerCase();
            return searchable.includes(query);
        });

        const compareText = (left, right) =>
            String(left || "").localeCompare(String(right || ""), undefined, {
                sensitivity: "base",
                numeric: true
            });
        filtered.sort((left, right) => {
            if (filters.sort === "title") {
                return compareText(left.title, right.title) || compareText(left.slug, right.slug);
            }
            if (filters.sort === "oldest") {
                return compareText(left.published_at, right.published_at) ||
                    compareText(left.title, right.title);
            }
            if (filters.sort === "newest") {
                return compareText(right.published_at, left.published_at) ||
                    compareText(left.title, right.title);
            }
            return compareText(right.updated_at, left.updated_at) ||
                compareText(left.title, right.title);
        });
        return filtered;
    }

    function paginatePosts(posts, requestedPage, pageSize) {
        const totalPages = Math.max(1, Math.ceil(posts.length / pageSize));
        const page = Math.min(Math.max(1, requestedPage), totalPages);
        const startIndex = (page - 1) * pageSize;
        return {
            items: posts.slice(startIndex, startIndex + pageSize),
            page,
            totalPages,
            start: posts.length ? startIndex + 1 : 0,
            end: Math.min(startIndex + pageSize, posts.length),
            total: posts.length
        };
    }

    function parseTags(value) {
        const seen = new Set();
        return value.split(",")
            .map(tag => tag.trim())
            .filter(tag => {
                const normalized = tag.toLocaleLowerCase();
                if (!normalized || seen.has(normalized)) return false;
                seen.add(normalized);
                return true;
            })
            .slice(0, 20);
    }

    function legacyContentToDocument(content) {
        return {
            type: "doc",
            children: String(content || "")
                .split(/\r?\n\s*\r?\n/)
                .map(paragraph => paragraph.trim())
                .filter(Boolean)
                .map(text => ({
                    type: "paragraph",
                    children: [{ type: "text", text, marks: [] }]
                }))
        };
    }

    function documentToPlainText(contentDocument) {
        const inlineText = nodes => (nodes || []).map(node => {
            if (node.type === "text") return node.text;
            if (node.type === "image") return node.alt || "";
            if (node.type === "listItem") return inlineText(node.children);
            return inlineText(node.children);
        }).join("");

        return (contentDocument?.children || []).map(block => {
            if (block.type === "list") {
                return block.children.map(item => inlineText(item.children)).join("\n");
            }
            return inlineText(block.children) || (block.type === "image" ? block.alt || "" : "");
        }).filter(Boolean).join("\n\n");
    }

    function slugFromTitle(value) {
        return value.toLocaleLowerCase()
            .normalize("NFKD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "")
            .slice(0, 100)
            .replace(/-+$/g, "");
    }

    function slugIsLocked(post) {
        return Boolean(post && (post.slug_locked || post.status === "published"));
    }

    window.BlogAdminUI = Object.freeze({
        documentToPlainText,
        filterAndSortPosts,
        legacyContentToDocument,
        paginatePosts,
        parseTags,
        slugIsLocked,
        slugFromTitle
    });
})();
