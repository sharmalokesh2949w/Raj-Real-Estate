const assert = require("node:assert/strict");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const cmsModuleUrl = pathToFileURL(
    require("node:path").join(__dirname, "..", "functions", "_shared", "d1-cms.mjs")
).href;

async function loadHandler() {
    const source = `
        import { handleApiRequest } from ${JSON.stringify(cmsModuleUrl)};
        export async function onRequest({ request, env }) {
            return handleApiRequest(request, env);
        }
    `;
    return import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
}

function failingRateLimitDatabase() {
    const statements = [];
    return {
        statements,
        DB: {
            prepare(sql) {
                statements.push(sql);
                return {
                    bind() {
                        return {
                            run: async () => {
                                throw new Error("simulated D1 rate-limit failure");
                            }
                        };
                    }
                };
            }
        }
    };
}

test("career rate-limit D1 failures return 503 without inserting applications", async () => {
    const { onRequest } = await loadHandler();
    const database = failingRateLimitDatabase();
    const request = new Request("https://preview.pages.test/api/career", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "cf-connecting-ip": "198.51.100.11"
        },
        body: JSON.stringify({
            name: "Synthetic Applicant",
            phone: "5550100",
            email: "applicant@example.test",
            address: "Test address",
            qualification: "Graduate",
            experience: "One year",
            appliedPosition: "Sales",
            resumeUrl: "",
            coverLetter: ""
        })
    });

    const response = await onRequest({ request, env: database });

    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
        error: "Career applications are temporarily unavailable. Please try again later."
    });
    assert.equal(database.statements.length, 1);
    assert.match(database.statements[0], /inquiry_rate_limits/);
    assert.doesNotMatch(database.statements.join("\n"), /INSERT INTO career_applications/);
});

test("inquiry rate-limit D1 failures return 503 without inserting inquiries", async () => {
    const { onRequest } = await loadHandler();
    const database = failingRateLimitDatabase();
    const request = new Request("https://preview.pages.test/api/inquiry", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "cf-connecting-ip": "198.51.100.12"
        },
        body: JSON.stringify({
            name: "Synthetic Inquiry",
            phone: "5550101",
            email: "inquiry@example.test",
            message: "Synthetic test"
        })
    });

    const response = await onRequest({ request, env: database });

    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
        error: "Enquiry storage is temporarily unavailable."
    });
    assert.equal(database.statements.length, 1);
    assert.match(database.statements[0], /inquiry_rate_limits/);
    assert.doesNotMatch(database.statements.join("\n"), /INSERT INTO inquiries/);
});
