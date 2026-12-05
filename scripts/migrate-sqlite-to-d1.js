const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");
const { parseProjectStaticImages } = require("../cms/project-static-images");
const {
    PRODUCTION_DATABASE_ID,
    PRODUCTION_DATABASE_NAME,
    verifyProductionDatabase
} = require("./production-d1");

const root = path.resolve(__dirname, "..");
const previewDatabaseName = "raj-real-estate-preview";
const expectedSourceCounts = Object.freeze({
    cms_projects: 11,
    cms_pages: 7,
    cms_blog_posts: 2,
    cms_settings: 5,
    inquiries: 0
});
const publicSettingKeys = Object.freeze([
    "officeAddress",
    "phone",
    "whatsapp",
    "email",
    "businessHours"
]);
const credentialLikeSettingValue =
    /github_pat_|gh[pousr]_[a-z0-9]{20,}|bearer\s+\S{12,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:password|secret|token|api[_-]?key)\s*[:=]\s*\S+/i;
const excludedTables = new Set([
    "admins",
    "cms_sessions",
    "cms_login_attempts",
    "api_rate_limits"
]);
const tables = {
    cms_pages: {
        columns: [
            "slug", "path", "label", "title", "seo_title", "seo_description",
            "content_json", "status", "updated_at"
        ],
        keys: [["slug"], ["path"]],
        notNull: [
            "slug", "path", "label", "title", "seo_title", "seo_description",
            "content_json", "status", "updated_at"
        ],
        required: ["slug", "path", "label", "title", "seo_title", "updated_at"],
        defaults: {
            seo_description: "",
            content_json: "{}",
            status: "published",
            updated_at: new Date().toISOString()
        },
        allowedValues: {
            status: ["published", "draft", "deleted"]
        }
    },
    cms_projects: {
        columns: [
            "slug", "name", "category", "location_label", "banner_label", "location",
            "summary", "description", "page_title", "seo_description", "card_image",
            "gallery_json", "layout_image", "map_image", "amenities_json", "video_url",
            "page_path", "featured", "sort_order", "status", "updated_at"
        ],
        keys: [["slug"]],
        notNull: [
            "slug", "name", "category", "location_label", "banner_label", "location",
            "summary", "description", "page_title", "seo_description", "card_image",
            "gallery_json", "layout_image", "map_image", "amenities_json", "video_url",
            "page_path", "featured", "sort_order", "status", "updated_at"
        ],
        required: ["slug", "name", "page_path", "updated_at"],
        defaults: {
            category: "jaipur",
            location_label: "",
            banner_label: "",
            location: "",
            summary: "",
            description: "",
            page_title: "",
            seo_description: "",
            card_image: "",
            gallery_json: "[]",
            layout_image: "",
            map_image: "",
            amenities_json: "[]",
            video_url: "",
            featured: 0,
            sort_order: 0,
            status: "published",
            updated_at: new Date().toISOString()
        },
        allowedValues: {
            status: ["published", "draft", "deleted"],
            featured: [0, 1]
        }
    },
    cms_settings: {
        columns: ["key", "value", "updated_at"],
        keys: [["key"]],
        notNull: ["key", "value", "updated_at"],
        required: ["key", "updated_at"],
        defaults: { updated_at: new Date().toISOString() }
    },
    cms_blog_posts: {
        columns: [
            "slug", "title", "excerpt", "content", "category", "featured_image",
            "published_at", "status", "created_at", "updated_at"
        ],
        keys: [["slug"]],
        notNull: [
            "slug", "title", "excerpt", "content", "category", "featured_image",
            "published_at", "status", "created_at", "updated_at"
        ],
        required: [
            "slug", "title", "content", "category", "featured_image",
            "published_at", "created_at", "updated_at"
        ],
        defaults: { status: "draft" },
        allowedValues: {
            status: ["published", "draft"]
        }
    },
    inquiries: {
        columns: [
            "id", "name", "phone", "email", "message", "budget", "project_name",
            "source_form", "source_page", "status", "submitted_at"
        ],
        keys: [["id"]],
        notNull: [
            "id", "name", "phone", "email", "message", "budget", "project_name",
            "source_form", "source_page", "status", "submitted_at"
        ],
        required: ["id", "name", "phone", "submitted_at"],
        defaults: {
            email: "",
            message: "",
            budget: "",
            project_name: "",
            source_form: "Website enquiry",
            source_page: "/",
            status: "new"
        },
        allowedValues: {
            status: ["new", "contacted", "closed"]
        }
    }
};

function sqlValue(value) {
    if (value === null || value === undefined) return "NULL";
    if (typeof value === "number") {
        if (!Number.isFinite(value)) {
            throw new Error("The SQLite database contains a non-finite numeric value.");
        }
        return String(value);
    }
    if (typeof value === "bigint") return value.toString();
    if (typeof value !== "string") {
        throw new Error("The SQLite database contains an unsupported field value.");
    }
    return `'${value.replace(/'/g, "''")}'`;
}

function getDatabasePath() {
    const configured = process.env.CMS_DATABASE_PATH ||
        path.join(process.env.CMS_DATA_DIR || "data", "cms.sqlite");
    return path.resolve(root, configured);
}

function parseArguments(args = process.argv.slice(2)) {
    const targets = args.filter(argument =>
        ["--local", "--remote", "--production"].includes(argument)
    );
    const apply = args.includes("--apply");
    if (targets.length !== 1 ||
        args.some(argument => !["--local", "--remote", "--production", "--apply"].includes(argument))) {
        throw new Error(
            "Choose exactly one target: --local, --remote (Preview), or --production."
        );
    }
    if (args.filter(argument => argument === "--apply").length > 1 ||
        (apply && targets[0] !== "--production")) {
        throw new Error("--apply is valid only once with --production.");
    }
    return {
        target: targets[0],
        apply: targets[0] === "--production" ? apply : true
    };
}

function getWranglerTarget(target) {
    if (target === "--production") {
        return { databaseName: PRODUCTION_DATABASE_NAME, env: "production", remote: true };
    }
    return {
        databaseName: previewDatabaseName,
        env: "preview",
        remote: target === "--remote"
    };
}

function normalizeWranglerStatements(payload) {
    let statements;
    if (Array.isArray(payload)) {
        statements = payload;
    } else if (payload && typeof payload === "object" &&
        payload.success === true && Array.isArray(payload.results)) {
        statements = [payload];
    } else {
        throw new Error("Wrangler D1 JSON is missing a statement result array.");
    }

    if (!statements.length || statements.some(statement =>
        !statement || typeof statement !== "object" || Array.isArray(statement) ||
        statement.success !== true || !Array.isArray(statement.results) ||
        statement.results.some(row => !row || typeof row !== "object" || Array.isArray(row))
    )) {
        throw new Error("Wrangler D1 JSON contains an incomplete or unsuccessful statement result.");
    }
    return statements;
}

function parseWranglerResult(result, { mode = "command" } = {}) {
    if (result?.error) {
        throw new Error("Wrangler D1 process could not be started.");
    }
    if (result?.status !== 0) {
        const status = Number.isInteger(result?.status)
            ? ` with exit code ${result.status}`
            : "";
        throw new Error(`Wrangler D1 operation failed${status}.`);
    }
    const output = Buffer.isBuffer(result.stdout)
        ? result.stdout.toString("utf8")
        : result.stdout;
    if (typeof output !== "string") {
        throw new Error("Wrangler D1 process returned no textual JSON output.");
    }
    if (!output.trim()) {
        throw new Error("Wrangler returned an empty D1 result.");
    }
    let payload;
    try {
        payload = JSON.parse(mode === "file" ? extractFileImportJson(output) : output);
    } catch {
        throw new Error("Wrangler returned malformed D1 JSON.");
    }
    return normalizeWranglerStatements(payload);
}

function extractFileImportJson(output) {
    const normalizedOutput = output.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "");
    const jsonStart = normalizedOutput.search(/[\[{]/);
    if (jsonStart < 0) throw new Error("Wrangler file import returned no JSON.");
    const progressLines = normalizedOutput.slice(0, jsonStart).split(/\r?\n/).filter(Boolean);
    const allowedProgressLines = new Set([
        "├ Checking if file needs uploading",
        "│",
        "│ ",
        "│ 🌀 Uploading complete."
    ]);
    if (progressLines.some(line =>
        !allowedProgressLines.has(line) &&
        !/^├ 🌀 Uploading [^\r\n]+$/.test(line)
    )) {
        throw new Error("Wrangler file import emitted unexpected output.");
    }
    return normalizedOutput.slice(jsonStart).trim();
}

function wranglerExecuteArgs(sql, target, { filePath } = {}) {
    const destination = getWranglerTarget(target);
    // Remote --file uses Wrangler's D1 bulk-import endpoint, not the query-result endpoint.
    const args = [
        wranglerPath(),
        "d1",
        "execute",
        destination.databaseName,
        destination.remote ? "--remote" : "--local",
        "--env",
        destination.env
    ];
    if (filePath) args.push("--file", filePath);
    else args.push("--command", sql);
    args.push("--json");
    if (target === "--local" && process.env.CMS_D1_LOCAL_PERSIST_TO) {
        args.push("--persist-to", path.resolve(root, process.env.CMS_D1_LOCAL_PERSIST_TO));
    }
    if (target !== "--local" && process.env.CMS_D1_LOCAL_PERSIST_TO) {
        throw new Error("CMS_D1_LOCAL_PERSIST_TO can only be used with --local.");
    }
    return args;
}

function executeSql(sql, target, { mode = "command" } = {}) {
    if (mode !== "command" && mode !== "file") {
        throw new Error("Unsupported Wrangler D1 execution mode.");
    }
    if (mode === "file" && !/^\s*INSERT\b/i.test(sql)) {
        throw new Error("Wrangler file mode is restricted to single-row INSERT statements.");
    }
    if (mode === "command" && sql.length > 24000) {
        throw new Error("D1 SQL exceeds the safe Wrangler command length; no operation was attempted.");
    }
    let temporaryDirectory;
    let sqlFile;
    try {
        if (mode === "file") {
            temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "raj-cms-d1-sql-"));
            sqlFile = path.join(temporaryDirectory, "statement.sql");
            fs.writeFileSync(sqlFile, sql, { encoding: "utf8", flag: "wx", mode: 0o600 });
        }
        const result = spawnSync(process.execPath, wranglerExecuteArgs(
            sql,
            target,
            sqlFile ? { filePath: sqlFile } : undefined
        ), {
            cwd: root,
            encoding: "utf8",
            maxBuffer: 16 * 1024 * 1024,
            windowsHide: true
        });
        return parseWranglerResult(result, { mode });
    } finally {
        if (sqlFile && fs.existsSync(sqlFile)) fs.unlinkSync(sqlFile);
        if (temporaryDirectory && fs.existsSync(temporaryDirectory)) fs.rmdirSync(temporaryDirectory);
    }
}

function wranglerPath() {
    return path.join(root, "node_modules", "wrangler", "bin", "wrangler.js");
}

function normalizeRow(row, definition) {
    return Object.fromEntries(definition.columns.map(column => [
        column,
        row[column] === undefined
            ? definition.defaults?.[column] ?? null
            : row[column]
    ]));
}

function projectStaticImages(row) {
    if (typeof row.page_path !== "string" ||
        !/^\/?projects\/[A-Za-z0-9._-]+(?:\.html)?$/i.test(row.page_path)) {
        return row;
    }
    const relativePath = row.page_path.replace(/^[/\\]/, "");
    const requestedPath = path.resolve(root, relativePath);
    const filePath = path.extname(requestedPath) ? requestedPath : `${requestedPath}.html`;
    const projectsDirectory = path.resolve(root, "projects") + path.sep;
    if (!filePath.startsWith(projectsDirectory) || !fs.existsSync(filePath)) return row;
    const images = parseProjectStaticImages(fs.readFileSync(filePath, "utf8"), row.slug);
    if (!String(row.layout_image || "").trim()) row.layout_image = images.layoutImage;
    if (!String(row.map_image || "").trim()) row.map_image = images.mapImage;
    return row;
}

function quoteIdentifier(identifier) {
    return `"${identifier.replace(/"/g, '""')}"`;
}

function keyPredicate(row, keys) {
    return `(${keys.map(key => {
        const value = row[key];
        if (value === null || value === undefined) return `${quoteIdentifier(key)} IS NULL`;
        return `${quoteIdentifier(key)} = ${sqlValue(value)}`;
    }).join(" AND ")})`;
}

function rowsEqual(left, right, columns) {
    return columns.every(column => left[column] === right[column]);
}

function validateSourceRows(table, rows, definition) {
    const seenKeys = new Map(definition.keys.map(keys => [keys, new Set()]));
    rows.forEach((row, rowIndex) => {
        for (const column of definition.notNull || []) {
            if (row[column] === null || row[column] === undefined) {
                throw new Error(
                    `${table} row ${rowIndex + 1} is missing required field ${column}.`
                );
            }
        }
        for (const column of definition.required || []) {
            if (typeof row[column] === "string" && !row[column].trim()) {
                throw new Error(
                    `${table} row ${rowIndex + 1} is missing required field ${column}.`
                );
            }
        }
        if (table === "cms_settings" && (
            !publicSettingKeys.includes(row.key) ||
            credentialLikeSettingValue.test(row.value)
        )) {
            throw new Error(
                "cms_settings contains an unknown, private, or credential-like setting; import is refused."
            );
        }
        if (table === "inquiries" &&
            (!Number.isSafeInteger(row.id) || row.id < 1)) {
            throw new Error(`${table} row ${rowIndex + 1} has an invalid required field id.`);
        }
        for (const [column, allowedValues] of Object.entries(definition.allowedValues || {})) {
            if (!allowedValues.includes(row[column])) {
                throw new Error(
                    `${table} row ${rowIndex + 1} has an invalid value for ${column}.`
                );
            }
        }
        for (const keys of definition.keys) {
            const key = JSON.stringify(keys.map(column => {
                const value = row[column];
                return typeof value === "string" && keys.length === 1 &&
                    column === "email" ? value.toLowerCase() : value;
            }));
            const seen = seenKeys.get(keys);
            if (seen.has(key)) {
                throw new Error(
                    `${table} contains duplicate source key (${keys.join(", ")}).`
                );
            }
            seen.add(key);
        }
    });
}

function assertSafeImportPlans(plans) {
    for (const plan of plans) {
        if (excludedTables.has(plan.table) || !tables[plan.table]) {
            throw new Error(`Refusing to import excluded or unsupported table ${plan.table}.`);
        }
        if (plan.definition.columns.some(column =>
            /password|salt|token|session/i.test(column)
        )) {
            throw new Error(`Refusing sensitive fields in table ${plan.table}.`);
        }
        validateSourceRows(plan.table, plan.rows, plan.definition);
    }
}

function classifyImportRows(sourceRows, existingRows, definition) {
    const counts = { insert: 0, skipped: 0, conflicts: 0 };
    const insertRows = [];
    for (const sourceRow of sourceRows) {
        const matches = existingRows.filter(existingRow =>
            definition.keys.some(keys => keys.every(key =>
                sourceRow[key] === existingRow[key]
            ))
        );
        if (!matches.length) {
            counts.insert += 1;
            insertRows.push(sourceRow);
        } else if (matches.length === 1 &&
            rowsEqual(sourceRow, matches[0], definition.columns)) {
            counts.skipped += 1;
        } else {
            counts.conflicts += 1;
        }
    }
    return { counts, insertRows };
}

function queryExistingRows(table, sourceRows, definition, target) {
    if (!sourceRows.length) return [];
    const existingRows = [];
    for (let offset = 0; offset < sourceRows.length; offset += 25) {
        const batch = sourceRows.slice(offset, offset + 25);
        const predicates = batch.flatMap(row =>
            definition.keys.map(keys => keyPredicate(row, keys))
        );
        const sql = `SELECT ${definition.columns.map(quoteIdentifier).join(", ")} ` +
            `FROM ${quoteIdentifier(table)} WHERE ${predicates.join(" OR ")}`;
        existingRows.push(...extractQueryRows(executeSql(sql, target), definition.columns));
    }
    return existingRows;
}

function extractQueryRows(statements, columns) {
    if (statements.length !== 1) {
        throw new Error("Wrangler D1 query returned an incomplete statement result.");
    }
    const rows = statements[0].results;
    if (rows.some(row => !columns.every(column => Object.hasOwn(row, column)))) {
        throw new Error("Wrangler D1 query returned rows with missing required columns.");
    }
    return rows;
}

function makeInsertStatement(table, row, definition) {
    return `INSERT INTO ${quoteIdentifier(table)} ` +
        `(${definition.columns.map(quoteIdentifier).join(", ")}) VALUES ` +
        `(${definition.columns.map(column => sqlValue(row[column])).join(", ")})`;
}

function insertRow(table, row, definition, target, execute = executeSql) {
    const statements = execute(
        `${makeInsertStatement(table, row, definition)};`,
        target,
        { mode: "file" }
    );
    const result = statements[0];
    if (statements.length !== 1 ||
        result?.meta?.rows_written !== 1 ||
        result?.results?.length !== 1 ||
        result.results[0]?.["Total queries executed"] !== 1 ||
        result.results[0]?.["Rows written"] !== 1) {
        throw new Error("D1 did not confirm the insert.");
    }
}

function createCounts() {
    return {
        inserted: 0,
        skipped: 0,
        conflicts: 0,
        failed: 0,
        deferred: 0,
        pending: 0,
        reconciled: 0
    };
}

function sumCounts(tableCounts) {
    const total = createCounts();
    for (const counts of Object.values(tableCounts)) {
        for (const key of Object.keys(total)) total[key] += counts[key];
    }
    return total;
}

function runImport(plans, {
    apply = false,
    target,
    queryExisting = (table, rows, definition) =>
        queryExistingRows(table, rows, definition, target),
    insert = (table, row, definition) => insertRow(table, row, definition, target)
} = {}) {
    assertSafeImportPlans(plans);
    const prepared = plans.map(plan => ({
        ...plan,
        ...classifyImportRows(
            plan.rows,
            queryExisting(plan.table, plan.rows, plan.definition),
            plan.definition
        )
    }));
    const tableCounts = Object.fromEntries(prepared.map(plan => [
        plan.table,
        {
            ...createCounts(),
            skipped: plan.counts.skipped,
            conflicts: plan.counts.conflicts
        }
    ]));
    const hasConflicts = prepared.some(plan => plan.counts.conflicts > 0);
    if (hasConflicts) {
        for (const plan of prepared) {
            tableCounts[plan.table].deferred = plan.insertRows.length;
        }
        return { tables: tableCounts, totals: sumCounts(tableCounts), partial: false };
    }
    if (!apply) {
        for (const plan of prepared) {
            tableCounts[plan.table].pending = plan.insertRows.length;
        }
        return { tables: tableCounts, totals: sumCounts(tableCounts), partial: false };
    }

    let stopped = false;
    for (let planIndex = 0; planIndex < prepared.length; planIndex += 1) {
        const plan = prepared[planIndex];
        const counts = tableCounts[plan.table];
        for (let rowIndex = 0; rowIndex < plan.insertRows.length; rowIndex += 1) {
            const row = plan.insertRows[rowIndex];
            try {
                insert(plan.table, row, plan.definition);
                counts.inserted += 1;
                continue;
            } catch {
                let reconciliation;
                try {
                    reconciliation = classifyImportRows(
                        [row],
                        queryExisting(plan.table, [row], plan.definition),
                        plan.definition
                    );
                } catch {
                    counts.failed += 1;
                }
                if (reconciliation?.counts.skipped) {
                    counts.skipped += 1;
                    counts.reconciled += 1;
                    continue;
                } else if (reconciliation?.counts.conflicts) {
                    counts.conflicts += 1;
                } else if (!reconciliation) {
                    // The write outcome could not be verified; stop and reconcile on a later dry-run.
                } else {
                    counts.failed += 1;
                }
                counts.deferred += plan.insertRows.length - rowIndex - 1;
                for (const laterPlan of prepared.slice(planIndex + 1)) {
                    tableCounts[laterPlan.table].deferred += laterPlan.insertRows.length;
                }
                stopped = true;
                break;
            }
        }
        if (stopped) break;
    }
    const totals = sumCounts(tableCounts);
    return {
        tables: tableCounts,
        totals,
        partial: stopped && (totals.inserted > 0 || totals.reconciled > 0),
        stopped
    };
}

function assertSourceCompleteness(availableTables, actualCounts, expectedCounts = expectedSourceCounts) {
    const missingTables = [];
    const countMismatches = [];
    for (const [table, expectedCount] of Object.entries(expectedCounts)) {
        if (!availableTables.has(table)) {
            missingTables.push(`${table} (expected ${expectedCount} rows)`);
        } else if (actualCounts[table] !== expectedCount) {
            countMismatches.push(
                `${table} expected ${expectedCount} rows, found ${actualCounts[table]}`
            );
        }
    }

    if (missingTables.length || countMismatches.length) {
        const issues = [];
        if (missingTables.length) issues.push(`missing tables: ${missingTables.join(", ")}`);
        if (countMismatches.length) issues.push(`count mismatches: ${countMismatches.join("; ")}`);
        throw new Error(
            `SQLite source completeness check failed (${issues.join("; ")}). No import was attempted.`
        );
    }
}

function readSource(databasePath, expectedCounts = expectedSourceCounts) {
    const source = new DatabaseSync(databasePath, { readOnly: true });
    try {
        const availableTables = new Set(source.prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table'"
        ).all().map(row => row.name));
        const actualCounts = {};
        for (const table of Object.keys(expectedCounts)) {
            if (availableTables.has(table)) {
                actualCounts[table] = source.prepare(
                    `SELECT COUNT(*) AS count FROM ${quoteIdentifier(table)}`
                ).get().count;
            }
        }
        assertSourceCompleteness(availableTables, actualCounts, expectedCounts);

        const plans = [];
        for (const table of Object.keys(expectedCounts)) {
            const definition = tables[table];
            const availableColumns = new Set(source.prepare(
                `PRAGMA table_info(${quoteIdentifier(table)})`
            ).all().map(column => column.name));
            const missing = definition.columns.filter(column =>
                !availableColumns.has(column) &&
                !Object.hasOwn(definition.defaults || {}, column)
            );
            if (missing.length) {
                throw new Error(
                    `Cannot safely map ${table}; required columns are absent: ${missing.join(", ")}.`
                );
            }
            const rows = source.prepare(`SELECT * FROM ${quoteIdentifier(table)}`).all()
                .map(row => normalizeRow(row, definition));
            if (rows.length !== expectedCounts[table]) {
                throw new Error(
                    `SQLite source count changed while being read: ${table} expected ` +
                    `${expectedCounts[table]} rows, found ${rows.length}. No import was attempted.`
                );
            }
            if (table === "cms_projects") rows.forEach(projectStaticImages);
            validateSourceRows(table, rows, definition);
            plans.push({ table, definition, rows });
        }
        return plans;
    } finally {
        source.close();
    }
}

function printReport(report) {
    for (const [table, counts] of Object.entries(report.tables)) {
        console.log(
            `${table}: inserted=${counts.inserted}, skipped=${counts.skipped}, ` +
            `conflicts=${counts.conflicts}, failed=${counts.failed}, ` +
            `pending=${counts.pending}, deferred=${counts.deferred}, ` +
            `reconciled=${counts.reconciled}`
        );
    }
    const counts = report.totals;
    console.log(
        `Totals: inserted=${counts.inserted}, skipped=${counts.skipped}, ` +
        `conflicts=${counts.conflicts}, failed=${counts.failed}, ` +
        `pending=${counts.pending}, deferred=${counts.deferred}, ` +
        `reconciled=${counts.reconciled}, partial=${Boolean(report.partial)}`
    );
}

function main(args = process.argv.slice(2)) {
    const options = parseArguments(args);
    const databasePath = getDatabasePath();
    if (!fs.existsSync(databasePath)) {
        throw new Error(`SQLite database not found at ${databasePath}. No data was imported.`);
    }
    const plans = readSource(databasePath);
    const target = options.target;
    if (target === "--production") {
        const database = verifyProductionDatabase();
        console.log(`Verified Production D1: ${database.name} (${database.id}).`);
        console.log(options.apply
            ? "Production import apply mode explicitly enabled."
            : "Production dry-run mode; no D1 writes will be performed.");
    }
    const report = runImport(plans, {
        target,
        apply: options.apply
    });
    for (const plan of plans) {
        console.log(
            `Source ${plan.table}: ${plan.rows.length} rows (expected ${expectedSourceCounts[plan.table]}).`
        );
    }
    printReport(report);
    if (report.stopped) {
        console.error(
            "Import stopped at the first uncertain or failed write. Rerun a dry-run to reconcile before retrying."
        );
    }
    if (report.totals.conflicts || report.totals.failed || report.stopped) {
        throw new Error(
            "Import stopped or requires conflict review. Existing D1 records were not overwritten."
        );
    }
    if (target === "--production" && !options.apply) {
        console.log("Dry-run complete. No Production D1 writes were performed.");
    }
    console.log(`SQLite source: ${databasePath}`);
    console.log("Administrator, session, login-attempt, and rate-limit tables are excluded.");
}

if (require.main === module) {
    try {
        main();
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}

module.exports = {
    assertSourceCompleteness,
    assertSafeImportPlans,
    classifyImportRows,
    excludedTables,
    expectedSourceCounts,
    extractQueryRows,
    getWranglerTarget,
    insertRow,
    parseArguments,
    parseWranglerResult,
    projectStaticImages,
    publicSettingKeys,
    readSource,
    runImport,
    sqlValue,
    tables,
    validateSourceRows,
    wranglerExecuteArgs
};
