const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { buildPages, isPrivateAssetPath, isPublicAssetPath } = require("../scripts/build-pages");

const root = path.resolve(__dirname, "..");

test("Pages asset allowlist excludes environment files and private server data", () => {
    for (const file of [
        ".env",
        ".env.production",
        "data/cms.sqlite",
        "data/uploads/image.png",
        "uploads/private.json",
        "functions/api/route.js",
        "cms/router.js",
        "cms/project-template-private-copy.html",
        "node_modules/express/index.js",
        "private.key",
        "backup.sqlite-wal"
    ]) {
        assert.equal(isPrivateAssetPath(file), true, file);
        assert.equal(isPublicAssetPath(file), false, file);
    }
    assert.equal(isPublicAssetPath("server.js"), false);

    for (const file of [
        "index.html",
        "projects.html",
        "admin/index.html",
        "admin/admin.js",
        "cms/project-template.html",
        "css/custom.css",
        "images/heritage/1.png",
        "projects/heritage.html",
        "uploads/cms-image.png",
        "Propertys/index.html",
        "CNAME",
        "sitemap.xml"
    ]) {
        assert.equal(isPublicAssetPath(file), true, file);
    }
});

test("Pages release keeps all Functions sources at the repository root", () => {
    const requiredFiles = [
        "functions/_middleware.js",
        "functions/api/[[path]].js",
        "functions/blog/[slug].js",
        "functions/projects/[slug].js",
        "functions/uploads/[[path]].js",
        "functions/_shared/backend-proxy.mjs",
        "functions/_shared/d1-auth.mjs",
        "functions/_shared/d1-cms.mjs"
    ];
    const config = fs.readFileSync(path.join(root, "wrangler.toml"), "utf8");

    assert.match(config, /pages_build_output_dir\s*=\s*["']\.\/dist["']/);
    for (const relativePath of requiredFiles) {
        assert.equal(fs.statSync(path.join(root, relativePath)).isFile(), true, relativePath);
        assert.equal(isPublicAssetPath(relativePath), false, relativePath);
    }
});

test("sitemap contains only the stable static route inventory", () => {
    const sitemap = fs.readFileSync(path.join(root, "sitemap.xml"), "utf8");
    const locations = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)]
        .map(match => match[1]);
    const staticRoutes = new Map([
        ["/", "index.html"],
        ["/about", "about.html"],
        ["/career", "career.html"],
        ["/contact", "contact.html"],
        ["/projects", "projects.html"],
        ["/blog", "blog.html"],
        ["/privacypolicy", "privacypolicy.html"],
        ["/why-us", "why-us.html"]
    ]);

    assert.match(sitemap, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
    assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
    assert.equal(locations.length, staticRoutes.size);
    assert.doesNotMatch(sitemap, /\/Propertys\//);
    for (const location of locations) {
        const url = new URL(location);
        assert.equal(url.origin, "https://rajrealestate.co");
        assert.ok(staticRoutes.has(url.pathname), location);
        assert.equal(fs.existsSync(path.join(root, staticRoutes.get(url.pathname))), true, location);
    }
});

test("Pages clean build includes a valid root sitemap outside the indexed file list", () => {
    const temporaryRoot = fs.mkdtempSync(path.join(root, ".pages-sitemap-test-"));
    const outputDirectory = path.join(temporaryRoot, "dist");

    try {
        const copiedFiles = buildPages({
            rootDirectory: root,
            outputDirectory,
            indexedFiles: ["index.html"]
        });

        assert.ok(copiedFiles.includes("sitemap.xml"));
        const builtSitemapPath = path.join(outputDirectory, "sitemap.xml");
        assert.equal(fs.existsSync(builtSitemapPath), true);
        assert.equal(
            fs.readFileSync(builtSitemapPath, "utf8"),
            fs.readFileSync(path.join(root, "sitemap.xml"), "utf8")
        );
        assert.equal(fs.existsSync(path.join(outputDirectory, "functions")), false);
    } finally {
        fs.rmSync(temporaryRoot, { recursive: true, force: true });
    }
});

test("Preview GitHub uploads are isolated from the unchanged Production configuration", () => {
    const config = fs.readFileSync(path.join(root, "wrangler.toml"), "utf8");
    const preview = config.split("[env.preview.vars]")[1]?.split("[[env.preview.d1_databases]]")[0] || "";
    const production = config.split("[env.production]")[1] || "";

    assert.match(preview, /APP_ENV\s*=\s*"preview"/);
    assert.match(preview, /GITHUB_ENVIRONMENT\s*=\s*"preview"/);
    assert.match(preview, /GITHUB_BRANCH\s*=\s*"combined-integration"/);
    assert.match(preview, /GITHUB_UPLOAD_DIR\s*=\s*"uploads"/);
    assert.match(production, /APP_ENV\s*=\s*"production"/);
    assert.doesNotMatch(production, /GITHUB_(?:ENVIRONMENT|BRANCH|TOKEN)\s*=/);
    assert.match(production, /database_id\s*=\s*"00000000-0000-0000-0000-000000000000"/);
});

test("Pages build emits approved assets, resolves Propertys images, and leaves local environment files untouched", () => {
    const localEnvPath = path.join(root, ".env");
    const envStatBefore = fs.existsSync(localEnvPath) ? fs.statSync(localEnvPath) : null;
    const temporaryRoot = fs.mkdtempSync(path.join(root, ".pages-build-test-"));
    const outputDirectory = path.join(temporaryRoot, "dist");

    try {
        const copiedFiles = buildPages({ rootDirectory: root, outputDirectory });

        assert.ok(copiedFiles.includes("index.html"));
        assert.ok(copiedFiles.includes("admin/admin.js"));
        assert.ok(copiedFiles.includes("js/site.js"));
        assert.ok(copiedFiles.includes("images/heritage/1.png"));
        assert.ok(copiedFiles.includes("sitemap.xml"));
        assert.equal(fs.existsSync(path.join(outputDirectory, ".env")), false);
        assert.equal(fs.existsSync(path.join(outputDirectory, ".env.example")), false);
        assert.equal(fs.existsSync(path.join(outputDirectory, "server.js")), false);
        assert.deepEqual(
            fs.readdirSync(path.join(outputDirectory, "cms")),
            ["project-template.html"]
        );
        assert.equal(fs.existsSync(path.join(outputDirectory, "cms", "router.js")), false);
        assert.equal(fs.existsSync(path.join(outputDirectory, "functions")), false);
        assert.equal(fs.existsSync(path.join(outputDirectory, "sitemap.xml")), true);
        assert.equal(fs.existsSync(path.join(outputDirectory, "data")), false);
        assert.equal(fs.existsSync(path.join(outputDirectory, "uploads")), false);

        const propertySource = fs.readFileSync(path.join(root, "Propertys/index.html"), "utf8");
        assert.match(
            propertySource,
            /<meta\s+property=["']og:url["']\s+content=["']https:\/\/rajrealestate\.co\/Propertys\/["']/i
        );
        const imageMapMatch = propertySource.match(/var IMGS = (\{[\s\S]*?\n  \});/);
        assert.ok(imageMapMatch, "Propertys image map exists");
        const socialImageMatch = propertySource.match(
            /<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']/i
        );
        assert.ok(socialImageMatch, "Propertys social image exists");
        const imageMap = JSON.parse(imageMapMatch[1]);
        const imageReferences = [
            ...[...propertySource.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/gi)]
                .map(match => match[1]),
            ...Object.values(imageMap),
            new URL(socialImageMatch[1]).pathname
        ];
        for (const imageReference of imageReferences) {
            const imagePath = decodeURIComponent(
                new URL(imageReference, "https://preview.example").pathname
            );
            const builtImagePath = path.join(outputDirectory, ...imagePath.split("/").filter(Boolean));
            assert.equal(fs.existsSync(builtImagePath), true, imageReference);
        }

        assert.equal(fs.existsSync(localEnvPath), Boolean(envStatBefore));
        if (envStatBefore) {
            assert.equal(fs.statSync(localEnvPath).size, envStatBefore.size);
        }
    } finally {
        fs.rmSync(temporaryRoot, { recursive: true, force: true });
    }
});
