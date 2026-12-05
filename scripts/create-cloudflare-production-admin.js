const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { randomBytes, scryptSync } = require("node:crypto");
const { stdin, stdout } = require("node:process");
const { spawnSync } = require("node:child_process");
const {
    parseWranglerResult,
    wranglerExecuteArgs
} = require("./migrate-sqlite-to-d1");
const {
    verifyProductionDatabase
} = require("./production-d1");

const root = path.resolve(__dirname, "..");

function hiddenPrompt(prompt, input = stdin, output = stdout) {
    if (!input.isTTY || typeof input.setRawMode !== "function") {
        return Promise.reject(
            new Error("Run this command in an interactive terminal so the password is entered privately.")
        );
    }
    output.write(prompt);
    input.setRawMode(true);
    input.resume();
    return new Promise((resolve, reject) => {
        let value = "";
        const finish = error => {
            input.removeListener("data", onData);
            input.setRawMode(false);
            input.pause();
            output.write("\n");
            if (error) reject(error);
            else resolve(value);
        };
        const onData = chunk => {
            for (const character of chunk.toString("utf8")) {
                if (character === "\u0003") {
                    finish(new Error("Administrator setup cancelled."));
                    return;
                }
                if (character === "\r" || character === "\n") {
                    finish();
                    return;
                }
                if (character === "\u007f" || character === "\b") {
                    value = value.slice(0, -1);
                    continue;
                }
                if (character >= " " && character !== "\u007f" && value.length < 256) {
                    value += character;
                }
            }
        };
        input.on("data", onData);
    });
}

function promptEmail(input = stdin, output = stdout) {
    if (!input.isTTY) {
        return Promise.reject(new Error("Run this command in an interactive terminal."));
    }
    const readline = require("node:readline");
    const terminal = readline.createInterface({ input, output });
    return new Promise(resolve => {
        terminal.question("Production administrator email: ", answer => {
            terminal.close();
            resolve(answer.trim().toLowerCase());
        });
    });
}

function sqlString(value) {
    return `'${value.replace(/'/g, "''")}'`;
}

function adminSql(email, salt, hash, createdAt) {
    return `INSERT INTO admins (email, password_salt, password_hash, created_at) ` +
        `VALUES (${sqlString(email)}, ${sqlString(salt)}, ${sqlString(hash)}, ` +
        `${sqlString(createdAt)});`;
}

function wranglerArgs(sqlFile) {
    return wranglerExecuteArgs("", "--production", { filePath: sqlFile });
}

function wranglerQueryArgs(sql) {
    return wranglerExecuteArgs(sql, "--production");
}

function executeProductionSql(sql, { mode = "command", spawn = spawnSync } = {}) {
    if (mode !== "command" && mode !== "file") {
        throw new Error("Unsupported Production admin SQL mode.");
    }
    if (mode === "command" && !/^\s*SELECT\b/i.test(sql)) {
        throw new Error("Production admin command mode only permits read-only SELECT queries.");
    }
    if (mode === "file" && !/^\s*INSERT\s+INTO\s+admins\b/i.test(sql)) {
        throw new Error("Production admin file mode only permits INSERT into admins.");
    }

    let temporaryDirectory;
    let sqlFile;
    try {
        if (mode === "file") {
            temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "raj-cms-production-admin-"));
            sqlFile = path.join(temporaryDirectory, "statement.sql");
            fs.writeFileSync(sqlFile, sql, {
                encoding: "utf8",
                flag: "wx",
                mode: 0o600
            });
        }
        const args = mode === "command" ? wranglerQueryArgs(sql) : wranglerArgs(sqlFile);
        const result = spawn(process.execPath, args, {
            cwd: root,
            encoding: "utf8",
            maxBuffer: 1024 * 1024,
            windowsHide: true
        });
        return parseWranglerResult(result, { mode });
    } finally {
        if (sqlFile && fs.existsSync(sqlFile)) fs.unlinkSync(sqlFile);
        if (temporaryDirectory && fs.existsSync(temporaryDirectory)) fs.rmdirSync(temporaryDirectory);
    }
}

function adminRowsFromResult(result, email) {
    if (!Array.isArray(result) || result.length !== 1 ||
        result[0]?.success !== true || !Array.isArray(result[0]?.results)) {
        throw new Error("Production administrator lookup returned an incomplete result.");
    }
    const rows = result[0].results;
    if (rows.some(row =>
        !row || typeof row.email !== "string" || row.email.toLowerCase() !== email
    )) {
        throw new Error("Production administrator lookup returned an unexpected result.");
    }
    return rows;
}

function assertAdminInsertConfirmed(result) {
    const statement = Array.isArray(result) && result.length === 1 ? result[0] : null;
    if (statement?.success !== true ||
        statement.meta?.rows_written !== 1 ||
        statement.results?.length !== 1 ||
        statement.results[0]?.["Total queries executed"] !== 1 ||
        statement.results[0]?.["Rows written"] !== 1) {
        throw new Error("Wrangler did not confirm the Production administrator insert.");
    }
}

function createAdmin(email, password, {
    executeSql = executeProductionSql,
    salt = randomBytes(16).toString("hex"),
    createdAt = new Date().toISOString()
} = {}) {
    const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        throw new Error("Enter a valid administrator email address.");
    }
    if (typeof password !== "string" || password.length < 12 || password.length > 256) {
        throw new Error("Administrator passwords must be 12 to 256 characters long.");
    }

    const matchingAdmins = adminRowsFromResult(executeSql(
        `SELECT email FROM admins WHERE email = ${sqlString(normalizedEmail)} COLLATE NOCASE;`,
        { mode: "command" }
    ), normalizedEmail);
    if (matchingAdmins.length) {
        throw new Error("An administrator with this email already exists; no account was changed.");
    }

    const hash = scryptSync(password, salt, 64, {
        N: 16384,
        r: 8,
        p: 1,
        maxmem: 64 * 1024 * 1024
    }).toString("hex");
    assertAdminInsertConfirmed(executeSql(
        adminSql(normalizedEmail, salt, hash, createdAt),
        { mode: "file" }
    ));
    return { email: normalizedEmail };
}

async function main(dependencies = {}) {
    const verify = dependencies.verifyProductionDatabase || verifyProductionDatabase;
    const getEmail = dependencies.promptEmail || promptEmail;
    const getPassword = dependencies.hiddenPrompt || hiddenPrompt;
    const executeSql = dependencies.executeSql || executeProductionSql;
    const write = dependencies.write || (message => stdout.write(message));

    if (process.argv.slice(2).length && !dependencies.allowTestArguments) {
        throw new Error("This Production-only command does not accept target overrides.");
    }
    verify();
    const email = await getEmail();
    const password = await getPassword("Production administrator password (12-256 characters): ");
    const confirmation = await getPassword("Confirm password: ");
    if (password !== confirmation) throw new Error("Passwords do not match.");
    createAdmin(email, password, { executeSql });
    write("Production administrator created.\n");
}

if (require.main === module) {
    main().catch(error => {
        console.error(error.message);
        process.exitCode = 1;
    });
}

module.exports = {
    adminSql,
    createAdmin,
    executeProductionSql,
    hiddenPrompt,
    main,
    promptEmail,
    wranglerArgs,
    wranglerQueryArgs
};
