const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "raj-cms-seed-"));
const previousDatabasePath = process.env.CMS_DATABASE_PATH;
process.env.CMS_DATABASE_PATH = path.join(temporaryDirectory, "cms.sqlite");
const cmsDatabase = require("../cms/database");

test("local CMS seed marks the existing homepage featured cards as featured projects", t => {
    t.after(() => {
        cmsDatabase.db.close();
        fs.rmSync(temporaryDirectory, { recursive: true, force: true });
        if (previousDatabasePath === undefined) delete process.env.CMS_DATABASE_PATH;
        else process.env.CMS_DATABASE_PATH = previousDatabasePath;
    });

    cmsDatabase.seedInitialContent(root);

    const homepage = fs.readFileSync(path.join(root, "index.html"), "utf8");
    const sectionStart = homepage.indexOf("<!-- Featured Projects Grid");
    const sectionEnd = homepage.indexOf("</section>", sectionStart);
    assert.ok(sectionStart >= 0 && sectionEnd > sectionStart, "featured listing section exists");
    const section = homepage.slice(sectionStart, sectionEnd);
    const expectedSlugs = [...section.matchAll(
        /href=["']\/projects\/([a-z0-9-]+)(?:\.html)?(?:[?#][^"']*)?["']/gi
    )].map(match => match[1]).sort();
    const actualSlugs = cmsDatabase.db.prepare(
        "SELECT slug FROM cms_projects WHERE status = 'published' AND featured = 1 ORDER BY slug"
    ).all().map(row => row.slug);

    assert.ok(expectedSlugs.length > 0, "homepage has featured project links");
    assert.deepEqual(actualSlugs, expectedSlugs);
});
