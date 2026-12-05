const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { publicDirectories, rootFiles } = require("../scripts/build-pages");
const { parseProjectStaticImages } = require("../cms/project-static-images");
const { classifyImportRows, projectStaticImages, tables } =
    require("../scripts/migrate-sqlite-to-d1");

const root = path.resolve(__dirname, "..");
const output = path.join(root, "dist");

function collectFiles(directory) {
    if (!fs.existsSync(directory)) return [];
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        const fullPath = path.join(directory, entry.name);
        return entry.isDirectory() ? collectFiles(fullPath) : [fullPath];
    });
}

function publicSourceFiles() {
    const files = rootFiles
        .map(relativePath => path.join(root, relativePath))
        .filter(filePath => fs.existsSync(filePath));
    files.push(path.join(root, "cms", "project-template.html"));
    for (const [directory, extensions] of Object.entries(publicDirectories)) {
        files.push(...collectFiles(path.join(root, directory)).filter(filePath =>
            extensions.has(path.extname(filePath).toLowerCase()) &&
            !path.basename(filePath).startsWith(".")
        ));
    }
    return files;
}

function sha256(filePath) {
    return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

test("Pages output contains every allowlisted asset and excludes private repository files", () => {
    assert.ok(fs.existsSync(output), "run npm run build:pages before these tests");
    const sourceFiles = publicSourceFiles();
    const outputFiles = collectFiles(output);
    const outputNames = new Set(outputFiles.map(filePath =>
        path.relative(output, filePath).replace(/\\/g, "/")
    ));

    assert.equal(outputFiles.length, sourceFiles.length);
    for (const sourcePath of sourceFiles) {
        const relativePath = path.relative(root, sourcePath).replace(/\\/g, "/");
        const outputPath = path.join(output, relativePath);
        assert.ok(outputNames.has(relativePath), `${relativePath} is present in Pages output`);
        assert.equal(sha256(outputPath), sha256(sourcePath), `${relativePath} is unchanged`);
    }

    const forbiddenNames = new Set([
        ".env", ".dev.vars", "package.json", "package-lock.json", "server.js",
        "cms/database.js", "scripts", "migrations", "node_modules", "data"
    ]);
    for (const relativePath of outputNames) {
        assert.ok(!forbiddenNames.has(relativePath), `${relativePath} is excluded`);
        assert.ok(!relativePath.split("/").some(part =>
            forbiddenNames.has(part) || part.startsWith(".env")
        ), `${relativePath} contains no private path segment`);
    }

    for (const requiredPath of [
        "index.html",
        "about.html",
        "why-us.html",
        "projects.html",
        "career.html",
        "contact.html",
        "blog.html",
        "blog-post.html",
        "privacypolicy.html",
        "projects/heritage.html",
        "projects/navimumbai.html",
        "Propertys/index.html",
        "Propertys/images/sanklap 1.jpeg",
        "admin/index.html",
        "cms/project-template.html",
        "_redirects",
        "CNAME"
    ]) {
        assert.ok(outputNames.has(requiredPath), `${requiredPath} is in Pages output`);
    }
    const adminClient = fs.readFileSync(path.join(output, "admin", "admin.js"), "utf8");
    assert.doesNotMatch(adminClient, /GITHUB_TOKEN|api\.github\.com|Authorization\s*:/i);
});

test("Preview and Production use their separate verified D1 databases", () => {
    const config = JSON.parse(fs.readFileSync(path.join(root, "wrangler.jsonc"), "utf8"));
    assert.equal(config.pages_build_output_dir, "./dist");
    assert.equal(config.d1_databases.length, 1);
    assert.equal(config.d1_databases[0].database_name, "raj-real-estate-preview");
    assert.equal(config.d1_databases[0].database_id, "95ff6066-79bf-4a7b-bbbb-2b67a13948ee");
    assert.equal(config.env.preview.d1_databases.length, 1);
    assert.equal(config.env.preview.d1_databases[0].binding, "DB");
    assert.equal(config.env.preview.d1_databases[0].database_name, "raj-real-estate-preview");
    assert.equal(config.env.preview.d1_databases[0].database_id, "95ff6066-79bf-4a7b-bbbb-2b67a13948ee");
    assert.equal(config.env.production.d1_databases.length, 1);
    assert.equal(config.env.production.d1_databases[0].binding, "DB");
    assert.equal(config.env.production.d1_databases[0].database_name, "raj-real-estate-production");
    assert.equal(config.env.production.d1_databases[0].database_id, "3d397e97-2db9-4d46-a2b6-77084ead2cec");
    assert.equal(config.vars.GITHUB_BRANCH, undefined);
    assert.equal(config.env.preview.vars.GITHUB_OWNER, "sharmalokesh2949w");
    assert.equal(config.env.preview.vars.GITHUB_REPO, "Raj-Real-Estate");
    assert.equal(config.env.preview.vars.GITHUB_ENVIRONMENT, "preview");
    assert.equal(config.env.preview.vars.GITHUB_BRANCH, "cms-production-fix-2026-12-02");
    assert.equal(config.env.preview.vars.GITHUB_UPLOAD_DIR, "uploads");
    assert.equal(config.env.production.vars.GITHUB_ENVIRONMENT, "production");
    assert.equal(config.env.production.vars.GITHUB_BRANCH, "main");
    assert.notEqual(
        config.env.preview.d1_databases[0].database_id,
        config.env.production.d1_databases[0].database_id
    );
});

test("static project maps fill only missing CMS image paths", () => {
    const heritage = projectStaticImages({
        slug: "heritage",
        page_path: "/projects/heritage.html",
        card_image: "/images/heritage/1.png",
        gallery_json: '["/images/heritage/1.png"]',
        layout_image: "",
        map_image: ""
    });
    assert.equal(heritage.layout_image, "/images/heritage/map.png");
    assert.equal(heritage.map_image, "/images/heritage/map.png");
    assert.equal(heritage.card_image, "/images/heritage/1.png");
    assert.equal(heritage.gallery_json, '["/images/heritage/1.png"]');

    const existing = projectStaticImages({
        slug: "heritage",
        page_path: "/projects/heritage.html",
        layout_image: "/uploads/custom-layout.png",
        map_image: "/uploads/custom-map.png"
    });
    assert.equal(existing.layout_image, "/uploads/custom-layout.png");
    assert.equal(existing.map_image, "/uploads/custom-map.png");

    const villa = parseProjectStaticImages(
        fs.readFileSync(path.join(root, "projects", "riyasatsankalpvilla.html"), "utf8"),
        "riyasatsankalpvilla"
    );
    assert.equal(villa.layoutImage, "/images/sankalp/map.png");
    assert.equal(villa.mapImage, "/images/sankalp/map.png");
});

test("D1 import classifies identical rows, new rows, and conflicts without overwriting", () => {
    const definition = tables.cms_settings;
    const identical = { key: "phone", value: "1111111111", updated_at: "2026-01-01" };
    const conflict = { key: "email", value: "old@example.invalid", updated_at: "2026-01-01" };
    const added = { key: "businessHours", value: "Weekdays", updated_at: "2026-01-01" };
    const result = classifyImportRows(
        [identical, conflict, added],
        [identical, { ...conflict, value: "current@example.invalid" }],
        definition
    );

    assert.deepEqual(result.counts, { insert: 1, skipped: 1, conflicts: 1 });
    assert.deepEqual(result.insertRows, [added]);
});
