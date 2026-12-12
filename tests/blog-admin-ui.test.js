const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const root = path.resolve(__dirname, "..");

function loadBlogAdminUI() {
    const context = { window: {} };
    vm.createContext(context);
    vm.runInContext(
        fs.readFileSync(path.join(root, "admin", "blog-ui.js"), "utf8"),
        context,
        { filename: "admin/blog-ui.js" }
    );
    return context.window.BlogAdminUI;
}

function post(overrides = {}) {
    return {
        slug: "cedar-homes",
        title: "Cedar Homes",
        excerpt: "A synthetic article",
        content: "Synthetic body",
        category: "Market insights",
        author: "Synthetic Author",
        tags: ["Jaipur", "Homes"],
        status: "published",
        published_at: "2026-02-10",
        updated_at: "2026-02-11",
        ...overrides
    };
}

test("Blog dashboard search and filters match article metadata without mutating input", () => {
    const ui = loadBlogAdminUI();
    const posts = [
        post(),
        post({
            slug: "garden-villas",
            title: "Garden Villas",
            category: "New projects",
            author: "Second Author",
            tags: ["Green living"],
            status: "draft",
            published_at: "2026-01-08"
        })
    ];
    const result = ui.filterAndSortPosts(posts, {
        query: "green",
        status: "draft",
        category: "New projects",
        author: "Second Author",
        sort: "title"
    });

    assert.deepEqual(result.map(item => item.slug), ["garden-villas"]);
    assert.deepEqual(posts.map(item => item.slug), ["cedar-homes", "garden-villas"]);
});

test("Blog dashboard sorting and pagination clamp to valid page boundaries", () => {
    const ui = loadBlogAdminUI();
    const posts = Array.from({ length: 12 }, (_, index) => post({
        slug: `post-${index + 1}`,
        title: `Post ${index + 1}`,
        published_at: `2026-02-${String(index + 1).padStart(2, "0")}`,
        updated_at: `2026-02-${String(index + 1).padStart(2, "0")}`
    }));
    const newest = ui.filterAndSortPosts(posts, {
        query: "",
        status: "all",
        category: "all",
        author: "all",
        sort: "newest"
    });
    const page = ui.paginatePosts(newest, 9, 10);

    assert.equal(newest[0].slug, "post-12");
    assert.deepEqual(page.items.map(item => item.slug), ["post-2", "post-1"]);
    assert.equal(page.page, 2);
    assert.equal(page.totalPages, 2);
    assert.equal(page.start, 11);
    assert.equal(page.end, 12);
});

test("Blog content helpers preserve legacy paragraphs and normalize tags and slugs", () => {
    const ui = loadBlogAdminUI();
    const document = ui.legacyContentToDocument("First paragraph\n\nSecond paragraph");
    assert.equal(ui.documentToPlainText(document), "First paragraph\n\nSecond paragraph");
    assert.deepEqual(Array.from(ui.parseTags("Homes, Jaipur, homes, , Investment")), [
        "Homes",
        "Jaipur",
        "Investment"
    ]);
    assert.equal(ui.slugFromTitle("Café & Homes: Jaipur!"), "cafe-homes-jaipur");
});

test("Blog editor reflects durable slug locks after unpublishing", () => {
    const ui = loadBlogAdminUI();
    assert.equal(ui.slugIsLocked(post({ status: "draft", slug_locked: true })), true);
    assert.equal(ui.slugIsLocked(post({ status: "draft", slug_locked: false })), false);
    assert.equal(ui.slugIsLocked(post({ status: "published", slug_locked: false })), true);
});

test("Blog admin markup includes accessible listing, rich editor and metadata controls", () => {
    const html = fs.readFileSync(path.join(root, "admin", "index.html"), "utf8");
    const adminScript = fs.readFileSync(path.join(root, "admin", "admin.js"), "utf8");
    assert.match(html, /id="blogSearch"/);
    assert.match(html, /id="blogCategoryFilter"/);
    assert.match(html, /id="blogAuthorFilter"/);
    assert.match(html, /id="blogSort"/);
    assert.match(html, /id="blogPageSize"/);
    assert.match(html, /id="blogContentEditor"[^>]*contenteditable="true"/);
    assert.match(html, /id="blogSeoTitle"/);
    assert.match(html, /id="blogCanonicalUrl"/);
    assert.match(html, /id="blogSocialImage"/);
    assert.match(adminScript, /blogSlug"\)\.readOnly = slugLocked/);
    assert.match(adminScript, /slugIsLocked\(post\)/);
    for (const [, id] of adminScript.matchAll(/getElementById\("([^"]+)"\)/g)) {
        assert.match(html, new RegExp(`id="${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`), `${id} exists in the admin markup`);
    }
    assert.ok(
        html.indexOf("/admin/blog-ui.js") < html.indexOf("/admin/admin.js"),
        "Blog helpers load before the admin client"
    );
});
