const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const root = path.resolve(__dirname, "..");

function loadScript(relativePath, origin, apiBaseUrl) {
    const context = {
        window: {
            location: { origin },
            RAJ_API_BASE_URL: apiBaseUrl,
            dispatchEvent() {}
        },
        document: {
            addEventListener() {}
        },
        Event
    };
    vm.createContext(context);
    vm.runInContext(
        fs.readFileSync(path.join(root, relativePath), "utf8"),
        context,
        { filename: relativePath }
    );
    return context;
}

test("public CMS and form APIs default to same-origin URLs", () => {
    const context = loadScript("js/site.js", "https://rajrealestate.test", undefined);
    assert.equal(
        vm.runInContext("cmsApiUrl('/public/settings')", context),
        "https://rajrealestate.test/api/cms/public/settings"
    );
    assert.equal(
        vm.runInContext("publicApiUrl('/api/career')", context),
        "https://rajrealestate.test/api/career"
    );
    assert.equal(
        vm.runInContext("publicApiUrl('/api/inquiry')", context),
        "https://rajrealestate.test/api/inquiry"
    );

    const popupContext = loadScript("js/inquirypopup.js", "https://rajrealestate.test/", undefined);
    assert.equal(
        vm.runInContext("inquiryApiUrl(window.RAJ_API_BASE_URL, window.location.origin)", popupContext),
        "https://rajrealestate.test/api/inquiry"
    );
});

test("explicit CMS API base overrides remain supported and normalized", () => {
    const context = loadScript(
        "js/site.js",
        "https://rajrealestate.test",
        "https://cms.example.test/"
    );
    assert.equal(
        vm.runInContext("cmsApiUrl('/public/projects')", context),
        "https://cms.example.test/api/cms/public/projects"
    );
    assert.equal(
        vm.runInContext("publicApiUrl('/api/inquiry')", context),
        "https://cms.example.test/api/inquiry"
    );

    const popupContext = loadScript(
        "js/inquirypopup.js",
        "https://rajrealestate.test",
        "https://cms.example.test/"
    );
    assert.equal(
        vm.runInContext("inquiryApiUrl(window.RAJ_API_BASE_URL, window.location.origin)", popupContext),
        "https://cms.example.test/api/inquiry"
    );
});

test("successful empty CMS project responses clear stale static project cards", () => {
    const context = loadScript("js/site.js", "https://rajrealestate.test", undefined);
    const renderGrid = vm.runInContext("renderCmsProjectGrid", context);
    const renderFeatured = vm.runInContext("renderFeaturedProjects", context);
    let gridChildren = ["static project"];
    let featuredChildren = ["static featured project"];
    const grid = {
        querySelectorAll: () => [],
        replaceChildren(...children) {
            gridChildren = children;
        }
    };
    const featuredRow = {
        replaceChildren(...children) {
            featuredChildren = children;
        }
    };

    renderGrid(grid, []);
    renderFeatured(featuredRow, []);
    assert.deepEqual(gridChildren, []);
    assert.deepEqual(featuredChildren, []);
});

test("failed projects API requests preserve static project and featured cards", async () => {
    async function verifyFallback(projectsResponse) {
        const context = loadScript("js/site.js", "https://rajrealestate.test", undefined);
        context.window.location.pathname = "/projects";
        context.document.body = { dataset: {} };

        const gridChildren = ["existing static project"];
        const featuredChildren = ["existing static featured project"];
        const grid = {
            children: gridChildren,
            querySelectorAll: () => [],
            replaceChildren(...children) {
                this.children.splice(0, this.children.length, ...children);
            }
        };
        const featuredRow = {
            children: featuredChildren,
            replaceChildren(...children) {
                this.children.splice(0, this.children.length, ...children);
            }
        };
        const heading = {
            textContent: "Featured Listings",
            closest: () => ({ querySelector: () => featuredRow })
        };
        context.document.getElementById = id => id === "projectsGrid" ? grid : null;
        context.document.querySelectorAll = selector => selector === "h2" ? [heading] : [];

        const requests = [];
        context.fetch = async url => {
            requests.push(url);
            if (url.endsWith("/public/projects")) return projectsResponse();
            return { ok: false };
        };

        await assert.rejects(
            context.initializeCmsPublicContent(),
            /Published projects are unavailable|network failure/
        );
        assert.equal(requests.length, 3);
        assert.deepEqual(grid.children, ["existing static project"]);
        assert.deepEqual(featuredRow.children, ["existing static featured project"]);
    }

    await verifyFallback(async () => ({ ok: false, status: 503 }));
    await verifyFallback(async () => {
        throw new Error("network failure");
    });
});
