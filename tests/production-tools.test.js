const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { scrypt } = require("scrypt-js");
const { test } = require("node:test");
const {
    PRODUCTION_DATABASE_ID,
    PRODUCTION_DATABASE_NAME,
    assertProductionConfig,
    assertProductionIdentity,
    verifyProductionDatabase
} = require("../scripts/production-d1");
const {
    assertSourceCompleteness,
    parseArguments,
    expectedSourceCounts,
    extractQueryRows,
    getWranglerTarget,
    insertRow,
    parseWranglerResult,
    publicSettingKeys,
    readSource,
    runImport,
    tables,
    wranglerExecuteArgs
} = require("../scripts/migrate-sqlite-to-d1");
const {
    createAdmin,
    executeProductionSql,
    main: runAdminMain,
    wranglerArgs,
    wranglerQueryArgs
} = require("../scripts/create-cloudflare-production-admin");

function settingsPlan(rows) {
    return {
        table: "cms_settings",
        definition: tables.cms_settings,
        rows
    };
}

function setting(key, value = "value") {
    return { key, value, updated_at: "2026-11-30T00:00:00.000Z" };
}

function adminLookupResult(results = []) {
    return [{ success: true, results, meta: { duration: 1 } }];
}

function adminInsertResult() {
    return [{
        success: true,
        results: [{
            "Total queries executed": 1,
            "Rows read": 0,
            "Rows written": 1,
            "Database size (MB)": "0.01"
        }],
        meta: { rows_read: 0, rows_written: 1, duration: 1 }
    }];
}

test("Production target config and remote identity fail closed on mismatches", () => {
    const config = {
        env: {
            preview: {
                d1_databases: [{
                    binding: "DB",
                    database_name: "raj-real-estate-preview",
                    database_id: "95ff6066-79bf-4a7b-bbbb-2b67a13948ee"
                }]
            },
            production: {
                d1_databases: [{
                    binding: "DB",
                    database_name: PRODUCTION_DATABASE_NAME,
                    database_id: PRODUCTION_DATABASE_ID
                }]
            }
        }
    };
    assert.doesNotThrow(() => assertProductionConfig(config));
    assert.deepEqual(
        assertProductionIdentity({ uuid: PRODUCTION_DATABASE_ID }),
        { name: PRODUCTION_DATABASE_NAME, id: PRODUCTION_DATABASE_ID }
    );
    assert.throws(
        () => assertProductionConfig({
            ...config,
            env: {
                production: {
                    d1_databases: [{
                        binding: "DB",
                        database_name: PRODUCTION_DATABASE_NAME,
                        database_id: "not-production"
                    }]
                }
            }
        }),
        /do not match/
    );
    assert.throws(
        () => assertProductionIdentity({ uuid: "not-production" }),
        /identity verification failed/
    );
    assert.throws(() => assertProductionConfig({
        ...config,
        env: {
            ...config.env,
            preview: {
                d1_databases: [{
                    binding: "DB",
                    database_name: PRODUCTION_DATABASE_NAME,
                    database_id: PRODUCTION_DATABASE_ID
                }]
            }
        }
    }), /separate databases/);
});

test("Remote Production verification invokes D1 info only and checks the exact ID", () => {
    let command;
    const identity = verifyProductionDatabase({
        configPath: path.join(__dirname, "..", "wrangler.jsonc"),
        spawn: (executable, args) => {
            command = [executable, ...args];
            return { status: 0, stdout: JSON.stringify({ uuid: PRODUCTION_DATABASE_ID }) };
        }
    });
    assert.deepEqual(identity, {
        name: PRODUCTION_DATABASE_NAME,
        id: PRODUCTION_DATABASE_ID
    });
    assert.ok(command.includes("info"));
    assert.ok(command.includes(PRODUCTION_DATABASE_NAME));
    assert.ok(command.includes("--env"));
    assert.ok(command.includes("production"));
    assert.equal(command.includes("execute"), false);
});

test("Production importer defaults to dry-run and requires explicit apply", () => {
    assert.deepEqual(parseArguments(["--production"]), {
        target: "--production",
        apply: false
    });
    assert.deepEqual(parseArguments(["--production", "--apply"]), {
        target: "--production",
        apply: true
    });
    assert.deepEqual(parseArguments(["--remote"]), {
        target: "--remote",
        apply: true
    });
    assert.throws(() => parseArguments(["--production", "--remote"]), /exactly one target/);
    assert.throws(() => parseArguments(["--remote", "--apply"]), /only once with --production/);
    assert.deepEqual(getWranglerTarget("--production"), {
        databaseName: PRODUCTION_DATABASE_NAME,
        env: "production",
        remote: true
    });
    assert.deepEqual(getWranglerTarget("--remote"), {
        databaseName: "raj-real-estate-preview",
        env: "preview",
        remote: true
    });
});

test("Production dry-run performs zero writes", () => {
    let writeCount = 0;
    const report = runImport([settingsPlan([setting("email")])], {
        target: "--production",
        apply: false,
        queryExisting: () => [],
        insert: () => { writeCount += 1; }
    });
    assert.equal(writeCount, 0);
    assert.equal(report.totals.pending, 1);
    assert.equal(report.totals.inserted, 0);
    assert.equal(report.totals.deferred, 0);
});

test("Wrangler command JSON arrays and single-result objects are normalized", () => {
    const statement = {
        success: true,
        results: [{ slug: "project-one" }],
        meta: { duration: 1 }
    };
    assert.deepEqual(parseWranglerResult({
        status: 0,
        stdout: JSON.stringify([statement])
    }), [statement]);
    assert.deepEqual(parseWranglerResult({
        status: 0,
        stdout: JSON.stringify(statement)
    }), [statement]);
});

test("Wrangler command output supports multiple statements and successful empty results", () => {
    const statement = { success: true, results: [], meta: { duration: 1 } };
    const secondStatement = {
        success: true,
        results: [{ count: 2 }],
        meta: { duration: 2 }
    };
    assert.deepEqual(parseWranglerResult({
        status: 0,
        stdout: JSON.stringify([statement, secondStatement], null, 2)
    }), [statement, secondStatement]);
    assert.deepEqual(parseWranglerResult({
        status: 0,
        stdout: JSON.stringify(statement)
    }), [statement]);
});

test("Wrangler file imports return summaries; preflight uses command mode", () => {
    const fileImportSummary = [{
        success: true,
        results: [{
            "Total queries executed": 2,
            "Rows read": 0,
            "Rows written": 1,
            "Database size (MB)": "0.01"
        }],
        finalBookmark: "fixture-bookmark",
        meta: { rows_written: 1 }
    }];
    const fileOutput = [
        "├ Checking if file needs uploading",
        "│",
        JSON.stringify(fileImportSummary, null, 2)
    ].join("\n");
    assert.deepEqual(
        parseWranglerResult({ status: 0, stdout: fileOutput }, { mode: "file" }),
        fileImportSummary
    );
    assert.throws(
        () => extractQueryRows(fileImportSummary, ["slug", "name"]),
        /missing required columns/
    );
    assert.deepEqual(
        extractQueryRows([{ success: true, results: [], meta: {} }], ["slug", "name"]),
        []
    );
    const args = wranglerExecuteArgs("SELECT id FROM cms_projects", "--production");
    assert.ok(args.includes("--command"));
    assert.equal(args.includes("--file"), false);
    assert.ok(args.includes(PRODUCTION_DATABASE_NAME));
    assert.ok(args.includes("--remote"));
    const fileArgs = wranglerExecuteArgs("INSERT INTO cms_settings VALUES ('k', 'v')", "--production", {
        filePath: "C:\\private\\statement.sql"
    });
    assert.ok(fileArgs.includes("--file"));
    assert.equal(fileArgs.includes("--command"), false);
});

test("Wrangler 4.169.1 insert summary with colored upload progress is confirmed", () => {
    const fileImportSummary = [{
        success: true,
        results: [{
            "Total queries executed": 1,
            "Rows read": 0,
            "Rows written": 1,
            "Database size (MB)": "0.01"
        }],
        finalBookmark: "fixture-bookmark",
        meta: {
            duration: 1,
            rows_read: 0,
            rows_written: 1,
            size_after: 10000
        }
    }];
    const fileOutput = [
        "\u001b[90m├\u001b[39m Checking if file needs uploading",
        "\u001b[90m│\u001b[39m",
        "\u001b[90m├\u001b[39m 🌀 Uploading fixture.sql",
        "\u001b[90m│\u001b[39m 🌀 Uploading complete.",
        "\u001b[90m│\u001b[39m",
        JSON.stringify(fileImportSummary, null, 2)
    ].join("\n");
    const execute = (_sql, _target, options) =>
        parseWranglerResult({ status: 0, stdout: fileOutput }, options);

    assert.doesNotThrow(() =>
        insertRow("cms_settings", setting("email"), tables.cms_settings, "--production", execute)
    );
});

test("A D1 insert is confirmed only by a one-row Wrangler import summary", () => {
    let executedSql = "";
    let executionOptions;
    const execute = (sql, target, options) => {
        executedSql = sql;
        executionOptions = options;
        return [{
            success: true,
            results: [{ "Total queries executed": 1, "Rows written": 1 }],
            meta: { rows_written: 1 }
        }];
    };
    assert.doesNotThrow(() =>
        insertRow("cms_settings", setting("email"), tables.cms_settings, "--production", execute)
    );
    assert.match(executedSql, /^INSERT INTO "cms_settings"/);
    assert.doesNotMatch(executedSql, /SELECT changes/);
    assert.deepEqual(executionOptions, { mode: "file" });

    assert.throws(() =>
        insertRow("cms_settings", setting("email"), tables.cms_settings, "--production", () => [{
            success: true,
            results: [{ "Total queries executed": 1, "Rows written": 0 }],
            meta: { rows_written: 0 }
        }]),
    /did not confirm/);
});

test("Wrangler D1 parser rejects failed, malformed, noisy, and incomplete output", () => {
    const statement = { success: true, results: [], meta: { duration: 1 } };
    assert.throws(
        () => parseWranglerResult({
            status: 1,
            stdout: JSON.stringify({ error: { text: "fixture SQL failure" } })
        }),
        /exit code 1/
    );
    assert.throws(
        () => parseWranglerResult({ error: new Error("spawn failed"), status: null }),
        /could not be started/
    );
    assert.throws(
        () => parseWranglerResult({
            status: 0,
            stdout: `├ Checking if file needs uploading\n│\n${JSON.stringify([statement])}`,
            mode: "command"
        }),
        /malformed D1 JSON/
    );
    assert.throws(
        () => parseWranglerResult({
            status: 0,
            stdout: `Unexpected output\n${JSON.stringify([statement])}`
        }, { mode: "file" }),
        /malformed D1 JSON/
    );
    assert.throws(
        () => parseWranglerResult({
            status: 0,
            stdout: "",
            stderr: JSON.stringify([statement])
        }),
        /empty D1 result/
    );
    for (const stdout of [
        "[{\"success\":true,\"results\":[]}",
        "[]",
        JSON.stringify({ success: true, result: [statement] }),
        JSON.stringify({ success: true, results: null }),
        JSON.stringify([{ success: false, results: [] }]),
        JSON.stringify([{ success: true }]),
        JSON.stringify([{ success: true, results: [null] }])
    ]) {
        assert.throws(
            () => parseWranglerResult({ status: 0, stdout }),
            /(?:malformed|missing|incomplete)/
        );
    }
});

test("Source completeness rejects missing tables and unexpected record counts", () => {
    const expectedTables = new Set(Object.keys(expectedSourceCounts));
    const mismatchedCounts = { ...expectedSourceCounts, cms_projects: 0 };
    assert.throws(
        () => assertSourceCompleteness(expectedTables, mismatchedCounts),
        /cms_projects expected 11 rows, found 0/
    );

    assert.throws(
        () => assertSourceCompleteness(new Set(["cms_projects"]), { cms_projects: 10 }),
        error => {
            assert.match(error.message, /missing tables:/);
            assert.match(error.message, /cms_pages \(expected 7 rows\)/);
            assert.match(error.message, /cms_projects expected 11 rows, found 10/);
            return true;
        }
    );

    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "raj-import-incomplete-source-"));
    const databasePath = path.join(directory, "source.sqlite");
    const source = new DatabaseSync(databasePath);
    try {
        source.exec(`
            CREATE TABLE cms_projects (slug TEXT);
            INSERT INTO cms_projects VALUES ('project-1'), ('project-2');
        `);
    } finally {
        source.close();
    }
    try {
        assert.throws(
            () => readSource(databasePath),
            error => {
                assert.match(error.message, /missing tables:/);
                assert.match(error.message, /cms_pages \(expected 7 rows\)/);
                assert.match(error.message, /cms_projects expected 11 rows, found 2/);
                assert.match(error.message, /No import was attempted/);
                return true;
            }
        );
    } finally {
        fs.rmSync(directory, { recursive: true, force: true });
    }
});

test("Importer source counts match the reviewed local CMS inventory", () => {
    assert.deepEqual(expectedSourceCounts, {
        cms_projects: 11,
        cms_pages: 7,
        cms_blog_posts: 2,
        cms_settings: 5,
        inquiries: 0
    });
});

test("Source authentication, session, login-attempt, and rate-limit tables are excluded", () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "raj-import-exclusions-"));
    const databasePath = path.join(directory, "source.sqlite");
    const source = new DatabaseSync(databasePath);
    try {
        source.exec(`
            CREATE TABLE admins (
                id INTEGER PRIMARY KEY,
                email TEXT,
                password_salt TEXT,
                password_hash TEXT
            );
            CREATE TABLE cms_sessions (token_hash TEXT, admin_id INTEGER);
            CREATE TABLE cms_login_attempts (address TEXT, attempts INTEGER);
            CREATE TABLE api_rate_limits (address TEXT, route TEXT);
            CREATE TABLE cms_settings (key TEXT, value TEXT, updated_at TEXT);
            INSERT INTO admins VALUES (1, 'private@example.invalid', 'salt-marker', 'hash-marker');
            INSERT INTO cms_sessions VALUES ('session-marker', 1);
            INSERT INTO cms_login_attempts VALUES ('127.0.0.1', 1);
            INSERT INTO api_rate_limits VALUES ('127.0.0.1', '/api/career');
            INSERT INTO cms_settings VALUES ('email', 'public@example.invalid', '2026-11-30');
        `);
    } finally {
        source.close();
    }

    try {
        const plans = readSource(databasePath, { cms_settings: 1 });
        assert.deepEqual(plans.map(plan => plan.table), ["cms_settings"]);
        assert.doesNotMatch(
            JSON.stringify(plans),
            /password_salt|password_hash|salt-marker|hash-marker|session-marker/
        );
    } finally {
        fs.rmSync(directory, { recursive: true, force: true });
    }
});

test("Settings import is restricted to the five CMS-public keys", () => {
    const runtimeSource = fs.readFileSync(
        path.join(__dirname, "..", "functions", "_shared", "cms.js"),
        "utf8"
    );
    const runtimeAllowlist = runtimeSource.match(
        /const PUBLIC_SETTING_KEYS = \[([\s\S]*?)\];/
    );
    assert.ok(runtimeAllowlist, "CMS runtime exposes its public setting allowlist");
    assert.deepEqual(
        [...runtimeAllowlist[1].matchAll(/"([^"]+)"/g)].map(match => match[1]),
        publicSettingKeys
    );

    const secretValue = "github_pat_test_secret_value";
    assert.throws(
        () => runImport([settingsPlan([setting("githubToken", secretValue)])], {
            target: "--production",
            apply: true,
            queryExisting: () => assert.fail("unknown settings must fail before target reads"),
            insert: () => assert.fail("unknown settings must never be inserted")
        }),
        error => {
            assert.match(error.message, /unknown, private, or credential-like setting/);
            assert.doesNotMatch(error.message, /github_pat_test_secret_value/);
            return true;
        }
    );
    assert.throws(
        () => runImport([settingsPlan([setting("businessHours", `Bearer ${secretValue}`)])], {
            target: "--production",
            apply: true,
            queryExisting: () => assert.fail("credential-like values must fail before target reads"),
            insert: () => assert.fail("credential-like values must never be inserted")
        }),
        error => {
            assert.match(error.message, /credential-like setting/);
            assert.doesNotMatch(error.message, /github_pat_test_secret_value/);
            return true;
        }
    );

    for (const key of publicSettingKeys) {
        assert.doesNotThrow(() => runImport([settingsPlan([setting(key)])], {
            target: "--production",
            apply: false,
            queryExisting: () => []
        }));
    }
});

test("Duplicate source keys are rejected before target preflight", () => {
    let targetQueries = 0;
    assert.throws(() => runImport([
        settingsPlan([setting("email"), setting("email", "other")])
    ], {
        target: "--production",
        apply: true,
        queryExisting: () => { targetQueries += 1; return []; },
        insert: () => assert.fail("duplicate source key must never be inserted")
    }), /duplicate source key/);
    assert.equal(targetQueries, 0);
});

test("Required source fields are validated before target preflight", () => {
    let targetQueries = 0;
    assert.throws(() => runImport([
        settingsPlan([{ key: "", value: "value", updated_at: "2026-11-30" }])
    ], {
        target: "--production",
        apply: true,
        queryExisting: () => { targetQueries += 1; return []; },
        insert: () => assert.fail("invalid source row must never be inserted")
    }), /missing required field key/);
    assert.equal(targetQueries, 0);
});

test("Target conflicts abort all inserts before any write", () => {
    const existing = setting("email", "production@example.invalid");
    let writeCount = 0;
    const report = runImport([
        settingsPlan([setting("email", "source@example.invalid"), setting("phone")])
    ], {
        target: "--production",
        apply: true,
        queryExisting: () => [existing],
        insert: () => { writeCount += 1; }
    });
    assert.equal(writeCount, 0);
    assert.equal(report.totals.conflicts, 1);
    assert.equal(report.totals.deferred, 1);
});

test("Identical existing records are skipped without changing them", () => {
    const existing = setting("email", "production@example.invalid");
    const snapshot = { ...existing };
    let writeCount = 0;
    const report = runImport([
        settingsPlan([{ ...existing }])
    ], {
        target: "--production",
        apply: true,
        queryExisting: () => [existing],
        insert: () => { writeCount += 1; }
    });
    assert.equal(writeCount, 0);
    assert.deepEqual(existing, snapshot);
    assert.equal(report.totals.skipped, 1);
    assert.equal(report.totals.inserted, 0);
});

test("An unconfirmed but committed insert is reconciled and later rows continue safely", () => {
    const existing = [];
    let emailAttempts = 0;
    let phoneAttempts = 0;
    const report = runImport([
        settingsPlan([setting("email"), setting("phone")])
    ], {
        target: "--production",
        apply: true,
        queryExisting: (table, candidates) =>
            existing.filter(row => candidates.some(candidate => candidate.key === row.key)),
        insert: (table, row) => {
            if (row.key === "email") {
                emailAttempts += 1;
                existing.push({ ...row });
                throw new Error("simulated lost Wrangler confirmation");
            }
            phoneAttempts += 1;
            existing.push({ ...row });
        }
    });

    assert.equal(emailAttempts, 1);
    assert.equal(phoneAttempts, 1);
    assert.equal(report.totals.inserted, 1);
    assert.equal(report.totals.skipped, 1);
    assert.equal(report.totals.reconciled, 1);
    assert.equal(report.totals.failed, 0);
    assert.equal(report.totals.deferred, 0);
    assert.equal(report.partial, false);
    assert.equal(report.stopped, false);
});

test("Partial insert failure stops subsequent writes and reports resume counts", () => {
    const existing = [];
    let writes = 0;
    const rows = [setting("phone"), setting("whatsapp"), setting("businessHours")];
    const report = runImport([settingsPlan(rows)], {
        target: "--production",
        apply: true,
        queryExisting: (table, candidates) =>
            existing.filter(row => candidates.some(candidate => candidate.key === row.key)),
        insert: (table, row) => {
            writes += 1;
            if (row.key === "whatsapp") throw new Error("simulated failure");
            existing.push({ ...row });
        }
    });
    assert.equal(writes, 2);
    assert.equal(report.totals.inserted, 1);
    assert.equal(report.totals.failed, 1);
    assert.equal(report.totals.deferred, 1);
    assert.equal(report.partial, true);
    assert.equal(report.stopped, true);
});

test("Production admin creation rejects duplicate email without inserting", () => {
    let calls = 0;
    assert.throws(() => createAdmin("ADMIN@example.invalid", "long-test-password", {
        salt: "test-salt",
        executeSql: (sql, { mode }) => {
            calls += 1;
            assert.equal(mode, "command");
            assert.match(sql, /SELECT email FROM admins/);
            return adminLookupResult([{ email: "admin@example.invalid" }]);
        }
    }), /already exists/);
    assert.equal(calls, 1);
});

test("Production admin creation accepts a missing email using command SELECT then insert-only file mode", () => {
    const calls = [];
    const result = createAdmin(" ADMIN@example.invalid ", "long-test-password", {
        salt: "test-salt",
        executeSql: (sql, { mode }) => {
            calls.push({ sql, mode });
            return mode === "command"
                ? adminLookupResult()
                : adminInsertResult();
        }
    });

    assert.deepEqual(result, { email: "admin@example.invalid" });
    assert.equal(calls.length, 2);
    assert.equal(calls[0].mode, "command");
    assert.match(calls[0].sql, /^SELECT email FROM admins/);
    assert.equal(calls[1].mode, "file");
    assert.match(calls[1].sql, /^INSERT INTO admins/);
    assert.doesNotMatch(calls[1].sql, /\b(?:UPDATE|DELETE|REPLACE)\b/i);
});

test("Malformed Production admin SELECT output stops before insertion", () => {
    let spawnCalls = 0;
    assert.throws(() => createAdmin("admin@example.invalid", "long-test-password", {
        salt: "test-salt",
        executeSql: (sql, options) => executeProductionSql(sql, {
            ...options,
            spawn: (_executable, args) => {
                spawnCalls += 1;
                assert.ok(args.includes("--command"));
                assert.equal(args.includes("--file"), false);
                return { status: 0, stdout: "{malformed" };
            }
        })
    }), /malformed D1 JSON/);
    assert.equal(spawnCalls, 1);
});

test("Production admin insert parser accepts Wrangler progress with ANSI color", () => {
    const expected = adminInsertResult();
    const stdout = [
        "\u001b[90m├\u001b[39m Checking if file needs uploading",
        "\u001b[90m│\u001b[39m",
        "\u001b[90m├\u001b[39m 🌀 Uploading fixture.sql",
        "\u001b[90m│\u001b[39m 🌀 Uploading complete.",
        "\u001b[90m│\u001b[39m",
        JSON.stringify(expected, null, 2)
    ].join("\n");
    let commandArgs;
    const result = executeProductionSql("INSERT INTO admins (email) VALUES ('admin@example.invalid');", {
        mode: "file",
        spawn: (_executable, args) => {
            commandArgs = args;
            return { status: 0, stdout };
        }
    });

    assert.deepEqual(result, expected);
    assert.ok(commandArgs.includes("--file"));
    assert.equal(commandArgs.includes("--command"), false);
});

test("Admin password is absent from logs, SQL, and Wrangler command arguments", async () => {
    const password = "private-test-password-2026";
    const executedSql = [];
    const output = [];
    let promptCount = 0;
    await runAdminMain({
        allowTestArguments: true,
        verifyProductionDatabase: () => {},
        promptEmail: async () => "admin@example.invalid",
        hiddenPrompt: async () => {
            promptCount += 1;
            return password;
        },
        executeSql: (sql, { mode }) => {
            executedSql.push(sql);
            return mode === "command" ? adminLookupResult() : adminInsertResult();
        },
        write: message => output.push(message)
    });
    assert.equal(promptCount, 2);
    assert.equal(output.join("").includes(password), false);
    assert.equal(executedSql.join("\n").includes(password), false);
    assert.equal(wranglerArgs("temporary.sql").includes(password), false);
    assert.equal(JSON.stringify(wranglerArgs("temporary.sql")).includes(password), false);
    assert.equal(wranglerQueryArgs(`SELECT email FROM admins WHERE email = 'admin@example.invalid'`)
        .includes(password), false);
});

test("Production admin hash matches the CMS scrypt parameters", async () => {
    const password = "compatibility-test-password";
    const salt = "0123456789abcdef";
    let insertSql;
    createAdmin("admin@example.invalid", password, {
        salt,
        executeSql: (sql, { mode }) => {
            if (mode === "file") insertSql = sql;
            return mode === "command" ? adminLookupResult() : adminInsertResult();
        }
    });
    const match = insertSql.match(/'0123456789abcdef', '([0-9a-f]{128})'/);
    assert.ok(match, "admin insert contains a 64-byte hexadecimal hash");
    const expected = await scrypt(
        new TextEncoder().encode(password),
        new TextEncoder().encode(salt),
        16384,
        8,
        1,
        64
    );
    assert.equal(match[1], Buffer.from(expected).toString("hex"));
});
