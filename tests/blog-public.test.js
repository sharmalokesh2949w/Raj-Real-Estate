const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const root = path.resolve(__dirname, "..");

function loadBlogPublicHelpers() {
    let source = fs.readFileSync(
        path.join(root, "functions", "_shared", "blog-public.js"),
        "utf8"
    );
    source = source.replace(/^export function /gm, "function ");
    source += `
        globalThis.blogPublic = {
            blogPostFromRow,
            renderBlogArticlePage,
            renderBlogListingPage,
            relatedBlogPosts
        };
    `;
    const context = { URL };
    vm.createContext(context);
    vm.runInContext(source, context, { filename: "functions/_shared/blog-public.js" });
    return context.blogPublic;
}

function loadBlogRoute(relativePath, helpers) {
    let source = fs.readFileSync(path.join(root, relativePath), "utf8");
    source = source.replace(
        /^import\s*\{[\s\S]*?\}\s*from\s*["']\.\.\/_shared\/blog-public\.js["'];\s*/m,
        ""
    );
    source = source.replace(
        /^export async function onRequestGet\b/m,
        "async function onRequestGet"
    );
    source += "\nglobalThis.testHandler = onRequestGet;";
    const context = {
        Request,
        Response,
        Headers,
        URL,
        ...helpers
    };
    vm.createContext(context);
    vm.runInContext(source, context, { filename: relativePath });
    return context.testHandler;
}

function blogRow(overrides = {}) {
    return {
        slug: "jaipur-investment-guide",
        title: 'A <script>alert("x")</script> & Better Investment',
        excerpt: "A practical, synthetic guide for property buyers.",
        content: "",
        category: "Market insights",
        featured_image: "/images/heritage/1.png",
        published_at: "2026-10-29",
        author: "Synthetic Author",
        tags_json: '["Jaipur","Investment"]',
        seo_title: "Jaipur investment guide",
        seo_description: "Compare <safe> options & choose with confidence.",
        canonical_url: "https://rajrealestate.co/blog/jaipur-investment-guide",
        social_title: "A better Jaipur investment",
        social_description: "Synthetic social description.",
        social_image: "/images/heritage/1.png",
        content_json: JSON.stringify({
            type: "doc",
            children: [
                {
                    type: "heading",
                    level: 2,
                    children: [{ type: "text", text: "Why Jaipur?", marks: ["bold"] }]
                },
                {
                    type: "paragraph",
                    children: [{
                        type: "text",
                        text: "A safe text label",
                        marks: [],
                        href: "javascript:alert(1)"
                    }]
                },
                {
                    type: "heading",
                    level: 3,
                    children: [{ type: "text", text: "Compare locations", marks: [] }]
                },
                {
                    type: "list",
                    ordered: false,
                    children: [{
                        type: "listItem",
                        children: [{ type: "text", text: "Review access and amenities", marks: [] }]
                    }]
                },
                { type: "image", src: "/uploads/synthetic-inline.png", alt: "Synthetic home" }
            ]
        }),
        updated_at: "2026-10-30T12:00:00.000Z",
        ...overrides
    };
}

function assetsFor(relativePath) {
    const template = fs.readFileSync(path.join(root, relativePath), "utf8");
    return {
        async fetch(request) {
            assert.equal(new URL(request.url).pathname, `/${relativePath}`);
            return new Response(template, {
                headers: { "Content-Type": "text/html; charset=utf-8" }
            });
        }
    };
}

test("Pages Blog listing returns rendered cards, category controls, metadata and Blog schema", async () => {
    const helpers = loadBlogPublicHelpers();
    const onRequestGet = loadBlogRoute("functions/blog/index.js", {
        renderBlogListingPage: helpers.renderBlogListingPage
    });
    const posts = [
        blogRow(),
        blogRow({
            slug: "home-buying-checklist",
            title: "A Home Buying Checklist",
            category: "Home buying",
            featured_image: "/images/heritage/2.png",
            tags_json: '["Checklist"]',
            content_json: ""
        })
    ];
    const env = {
        DB: {
            prepare(sql) {
                assert.match(sql, /FROM cms_blog_posts/);
                assert.match(sql, /WHERE status = 'published'/);
                return { all: async () => ({ results: posts }) };
            }
        },
        ASSETS: assetsFor("blog.html")
    };
    const response = await onRequestGet({
        request: new Request("https://rajrealestate.test/blog"),
        env
    });
    const html = await response.text();

    assert.equal(response.status, 200);
    assert.match(response.headers.get("Cache-Control"), /no-store/);
    assert.match(html, /<link id="blogMetaCanonical" rel="canonical" href="https:\/\/rajrealestate\.co\/blog">/);
    assert.match(html, /class="blog-featured-card"/);
    assert.match(html, /A &lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt; &amp; Better Investment/);
    assert.match(html, /data-blog-category="Home buying"/);
    assert.match(html, /href="\/blog\/home-buying-checklist"/);
    const schema = html.match(/<script id="blogListingStructuredData" type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(schema);
    assert.equal(JSON.parse(schema[1])["@type"], "Blog");
});

test("Published Pages article response includes crawler-ready SEO, rich content, TOC, related posts and JSON-LD", async () => {
    const helpers = loadBlogPublicHelpers();
    const onRequestGet = loadBlogRoute("functions/blog/[slug].js", {
        renderBlogArticlePage: helpers.renderBlogArticlePage,
        relatedBlogPosts: helpers.relatedBlogPosts
    });
    const currentPost = blogRow();
    const relatedPost = blogRow({
        slug: "jaipur-property-checklist",
        title: "Jaipur Property Checklist",
        category: "Market insights",
        excerpt: "A related synthetic checklist.",
        tags_json: '["Jaipur","Planning"]',
        content_json: ""
    });
    const env = {
        DB: {
            prepare(sql) {
                return {
                    bind(slug) {
                        assert.equal(slug, currentPost.slug);
                        return sql.includes("slug <>")
                            ? { all: async () => ({ results: [relatedPost] }) }
                            : { first: async () => currentPost };
                    }
                };
            }
        },
        ASSETS: assetsFor("blog-post.html")
    };
    const response = await onRequestGet({
        request: new Request(`https://rajrealestate.test/blog/${currentPost.slug}`),
        params: { slug: currentPost.slug },
        env
    });
    const html = await response.text();

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Content-Type"), "text/html; charset=utf-8");
    assert.match(html, /data-blog-rendered="true"/);
    assert.match(html, /<title id="blogMetaTitle">Jaipur investment guide \| Raj Real Estate<\/title>/);
    assert.match(html, /<meta id="blogMetaDescription" name="description" content="Compare &lt;safe&gt; options &amp; choose with confidence\.">/);
    assert.match(html, /rel="canonical" href="https:\/\/rajrealestate\.co\/blog\/jaipur-investment-guide"/);
    assert.match(html, /property="og:title" content="A better Jaipur investment"/);
    assert.match(html, /name="twitter:image" content="https:\/\/rajrealestate\.co\/images\/heritage\/1\.png"/);
    assert.match(html, /id="blogArticleCopy"/);
    assert.match(html, /id="why-jaipur"/);
    assert.match(html, /href="#compare-locations"/);
    assert.match(html, /Review access and amenities/);
    assert.match(html, /alt="Synthetic home"/);
    assert.match(html, /Related articles/);
    assert.match(html, /href="\/blog\/jaipur-property-checklist"/);
    assert.doesNotMatch(html, /<a href="javascript:/i);
    assert.match(html, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/);

    const structuredData = html.match(/<script id="blogArticleStructuredData" type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(structuredData);
    const schema = JSON.parse(structuredData[1]);
    assert.equal(schema["@type"], "Article");
    assert.equal(schema.headline, currentPost.title);
    assert.equal(schema.mainEntityOfPage, currentPost.canonical_url);
    assert.deepEqual(Array.from(schema.keywords), ["Jaipur", "Investment"]);
});

test("Pages article route preserves the existing slug URL and returns 404 for unpublished posts", async () => {
    const onRequestGet = loadBlogRoute("functions/blog/[slug].js", {});
    let assetsCalled = false;
    const response = await onRequestGet({
        request: new Request("https://rajrealestate.test/blog/old-published-slug"),
        params: { slug: "old-published-slug" },
        env: {
            DB: { prepare: () => ({ bind: () => ({ first: async () => null }) }) },
            ASSETS: {
                fetch: async request => {
                    assetsCalled = true;
                    assert.equal(new URL(request.url).pathname, "/404.html");
                    return new Response("<h1>Not found</h1>");
                }
            }
        }
    });

    assert.equal(response.status, 404);
    assert.equal(assetsCalled, true);
});
