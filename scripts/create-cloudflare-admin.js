const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { scryptSync, randomBytes } = require("node:crypto");
const { stdin, stdout } = require("node:process");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const databaseName = "raj-real-estate-preview";

function hiddenPrompt(prompt) {
    if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
        return Promise.reject(new Error("Run this command in an interactive terminal so the password is entered privately."));
    }
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    return new Promise((resolve, reject) => {
        let value = "";
        const finish = error => {
            stdin.removeListener("data", onData);
            stdin.setRawMode(false);
            stdin.pause();
            stdout.write("\n");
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
                    if (value) {
                        value = value.slice(0, -1);
                        stdout.write("\b \b");
                    }
                    continue;
                }
                if (character >= " " && character !== "\u007f" && value.length < 256) {
                    value += character;
                    stdout.write("*");
                }
            }
        };
        stdin.on("data", onData);
    });
}

function sqlString(value) {
    return `'${value.replace(/'/g, "''")}'`;
}

function getTarget() {
    const args = process.argv.slice(2);
    if (args.length !== 1 || !["--local", "--remote"].includes(args[0])) {
        throw new Error("Choose exactly one target: run with --remote or --local.");
    }
    return args[0];
}

async function main() {
    const target = getTarget();
    const email = (await new Promise((resolve, reject) => {
        if (!stdin.isTTY) return reject(new Error("Run this command in an interactive terminal."));
        const readline = require("node:readline");
        const terminal = readline.createInterface({ input: stdin, output: stdout });
        terminal.question("Administrator email: ", answer => {
            terminal.close();
            resolve(answer.trim().toLowerCase());
        });
    }));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error("Enter a valid administrator email address.");
    }
    const password = await hiddenPrompt("Administrator password (12-256 characters): ");
    const confirmation = await hiddenPrompt("Confirm password: ");
    if (password.length < 12 || password.length > 256) {
        throw new Error("Administrator passwords must be 12 to 256 characters long.");
    }
    if (password !== confirmation) throw new Error("Passwords do not match.");

    const salt = randomBytes(16).toString("hex");
    const hash = scryptSync(password, salt, 64).toString("hex");
    const statement = `INSERT INTO admins (email, password_salt, password_hash, created_at) VALUES (${sqlString(email)}, ${sqlString(salt)}, ${sqlString(hash)}, ${sqlString(new Date().toISOString())});\n`;
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "raj-cms-admin-"));
    const sqlFile = path.join(directory, "create-admin.sql");
    try {
        fs.writeFileSync(sqlFile, statement, { encoding: "utf8", flag: "wx" });
        const wrangler = path.join(root, "node_modules", "wrangler", "bin", "wrangler.js");
        const result = spawnSync(process.execPath, [
            wrangler, "d1", "execute", databaseName, target, "--env", "preview", "--file", sqlFile
        ], {
            cwd: root,
            stdio: "inherit",
            windowsHide: true
        });
        if (result.error) throw result.error;
        if (result.status !== 0) throw new Error(`Wrangler D1 admin creation failed with exit code ${result.status}.`);
        stdout.write("Administrator account created in Cloudflare D1.\n");
    } finally {
        fs.unlinkSync(sqlFile);
        fs.rmdirSync(directory);
    }
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
