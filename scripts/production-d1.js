const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const PREVIEW_DATABASE_NAME = "raj-real-estate-preview";
const PREVIEW_DATABASE_ID = "95ff6066-79bf-4a7b-bbbb-2b67a13948ee";
const PRODUCTION_DATABASE_NAME = "raj-real-estate-production";
const PRODUCTION_DATABASE_ID = "3d397e97-2db9-4d46-a2b6-77084ead2cec";

function assertProductionConfig(config) {
    const configuredProduction = config?.env?.production?.d1_databases;
    const configuredPreview = config?.env?.preview?.d1_databases;
    const productionBindings = Array.isArray(configuredProduction)
        ? configuredProduction.filter(binding => binding.binding === "DB")
        : [];
    const previewBindings = Array.isArray(configuredPreview)
        ? configuredPreview.filter(binding => binding.binding === "DB")
        : [];
    if (productionBindings.length !== 1 ||
        productionBindings[0].database_name !== PRODUCTION_DATABASE_NAME ||
        productionBindings[0].database_id !== PRODUCTION_DATABASE_ID ||
        previewBindings?.length !== 1 ||
        previewBindings[0].database_name !== PREVIEW_DATABASE_NAME ||
        previewBindings[0].database_id !== PREVIEW_DATABASE_ID ||
        previewBindings[0].database_id === productionBindings[0].database_id) {
        throw new Error(
            "Preview and Production D1 bindings do not match their approved separate databases."
        );
    }
}

function assertProductionIdentity(info) {
    const record = Array.isArray(info) ? info[0] : info;
    const databaseId = record?.uuid ?? record?.database_id ?? record?.id;
    const databaseName = record?.database_name ?? record?.name;
    if (databaseId !== PRODUCTION_DATABASE_ID ||
        (databaseName !== undefined && databaseName !== PRODUCTION_DATABASE_NAME)) {
        throw new Error(
            "Remote D1 identity verification failed; no Production SQL was executed."
        );
    }
    return {
        name: PRODUCTION_DATABASE_NAME,
        id: PRODUCTION_DATABASE_ID
    };
}

function verifyProductionDatabase({
    spawn = spawnSync,
    configPath = path.join(root, "wrangler.jsonc")
} = {}) {
    let config;
    try {
        config = JSON.parse(fs.readFileSync(configPath, "utf8"));
    } catch {
        throw new Error("Could not read the Wrangler configuration as JSON.");
    }
    assertProductionConfig(config);

    const wrangler = path.join(root, "node_modules", "wrangler", "bin", "wrangler.js");
    const result = spawn(process.execPath, [
        wrangler,
        "d1",
        "info",
        PRODUCTION_DATABASE_NAME,
        "--env",
        "production",
        "--json"
    ], {
        cwd: root,
        encoding: "utf8",
        maxBuffer: 1024 * 1024,
        windowsHide: true
    });
    if (result.error || result.status !== 0) {
        throw new Error(
            "Could not verify the remote Production D1 identity; no Production SQL was executed."
        );
    }
    let info;
    try {
        info = JSON.parse(result.stdout);
    } catch {
        throw new Error(
            "Wrangler returned unreadable D1 identity data; no Production SQL was executed."
        );
    }
    return assertProductionIdentity(info);
}

module.exports = {
    PRODUCTION_DATABASE_ID,
    PRODUCTION_DATABASE_NAME,
    assertProductionConfig,
    assertProductionIdentity,
    verifyProductionDatabase
};
