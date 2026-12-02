const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const projectRoot = path.resolve(__dirname, "..");
const publicDirectories = new Set([
    "admin",
    "css",
    "images",
    "js",
    "projects",
    "Propertys"
]);
const privateDirectories = new Set([
    ".git",
    "cms",
    "customer-data",
    "customer-uploads",
    "data",
    "functions",
    "local-data",
    "node_modules",
    "routes",
    "scripts",
    "tests",
    "uploads"
]);
const publicExtensions = new Set([
    ".css",
    ".eot",
    ".gif",
    ".html",
    ".ico",
    ".jpeg",
    ".jpg",
    ".js",
    ".json",
    ".mjs",
    ".mp4",
    ".pdf",
    ".png",
    ".svg",
    ".ttf",
    ".webm",
    ".webp",
    ".woff",
    ".woff2",
    ".xml"
]);
const privateExtensions = new Set([
    ".crt",
    ".db",
    ".key",
    ".pem",
    ".sqlite",
    ".sqlite3"
]);
const requiredPagesFunctionFiles = [
    "functions/_middleware.js",
    "functions/api/[[path]].js",
    "functions/blog/[slug].js",
    "functions/projects/[slug].js",
    "functions/uploads/[[path]].js",
    "functions/_shared/backend-proxy.mjs",
    "functions/_shared/d1-auth.mjs",
    "functions/_shared/d1-cms.mjs"
];
const requiredPublicStaticFiles = ["sitemap.xml"];

function isPrivateAssetPath(relativePath) {
    const normalizedPath = relativePath.replace(/\\/g, "/");
    const segments = normalizedPath.split("/");
    const filename = segments[segments.length - 1];
    const extension = path.posix.extname(filename).toLowerCase();

    return segments.some(segment =>
        privateDirectories.has(segment.toLowerCase()) ||
        /^\.env(?:\.|$)/i.test(segment)
    ) || privateExtensions.has(extension) ||
        /\.(?:sqlite|sqlite3|db)(?:-|$)/i.test(filename);
}

function isPublicAssetPath(relativePath) {
    const normalizedPath = relativePath.replace(/\\/g, "/");
    if (/^uploads\/[A-Za-z0-9._-]+\.(?:png|jpe?g|webp)$/i.test(normalizedPath)) return true;
    if (normalizedPath === "cms/project-template.html") return true;
    if (!normalizedPath || isPrivateAssetPath(normalizedPath)) return false;

    if (normalizedPath === "CNAME" ||
        normalizedPath === "_headers" ||
        normalizedPath === "_redirects" ||
        normalizedPath === "sitemap.xml") {
        return true;
    }

    const segments = normalizedPath.split("/");
    if (segments.length === 1) {
        return path.posix.extname(normalizedPath).toLowerCase() === ".html";
    }
    return publicDirectories.has(segments[0]) &&
        publicExtensions.has(path.posix.extname(normalizedPath).toLowerCase());
}

function trackedFiles(rootDirectory) {
    const output = execFileSync("git", ["ls-files", "--cached", "-z"], {
        cwd: rootDirectory,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"]
    });
    return output.split("\0").filter(Boolean);
}

function validatePagesFunctionSources(rootDirectory) {
    const missing = requiredPagesFunctionFiles.filter(relativePath => {
        const sourcePath = path.join(rootDirectory, ...relativePath.split("/"));
        return !fs.existsSync(sourcePath) || !fs.statSync(sourcePath).isFile();
    });
    if (missing.length) {
        throw new Error(`Pages Function source files are missing: ${missing.join(", ")}`);
    }
}

function buildPages({
    rootDirectory = projectRoot,
    outputDirectory = path.join(rootDirectory, "dist"),
    indexedFiles
} = {}) {
    const resolvedRoot = path.resolve(rootDirectory);
    const resolvedOutput = path.resolve(outputDirectory);
    if (resolvedOutput === resolvedRoot ||
        !resolvedOutput.startsWith(`${resolvedRoot}${path.sep}`)) {
        throw new Error("Pages output directory must be inside the project directory.");
    }

    const outputStat = fs.existsSync(resolvedOutput)
        ? fs.lstatSync(resolvedOutput)
        : null;
    if (outputStat?.isSymbolicLink()) {
        throw new Error("Pages output directory must not be a symbolic link.");
    }
    if (outputStat && !outputStat.isDirectory()) {
        throw new Error("Pages output path exists and is not a directory.");
    }
    validatePagesFunctionSources(resolvedRoot);
    const sourceFiles = new Set(indexedFiles ?? trackedFiles(resolvedRoot));
    for (const relativePath of requiredPublicStaticFiles) {
        const sourcePath = path.join(resolvedRoot, ...relativePath.split("/"));
        const sourceStat = fs.existsSync(sourcePath) ? fs.lstatSync(sourcePath) : null;
        if (!sourceStat?.isFile()) {
            throw new Error(`Required public file is missing: ${relativePath}`);
        }
        sourceFiles.add(relativePath);
    }
    if (outputStat) fs.rmSync(resolvedOutput, { recursive: true, force: true });
    fs.mkdirSync(resolvedOutput, { recursive: true });

    const copiedFiles = [];
    for (const relativePath of sourceFiles) {
        if (!isPublicAssetPath(relativePath)) continue;

        const sourcePath = path.join(resolvedRoot, ...relativePath.split("/"));
        const sourceStat = fs.lstatSync(sourcePath);
        if (!sourceStat.isFile()) continue;

        const destinationPath = path.join(resolvedOutput, ...relativePath.split("/"));
        fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
        fs.copyFileSync(sourcePath, destinationPath);
        copiedFiles.push(relativePath);
    }

    if (!copiedFiles.includes("index.html")) {
        throw new Error("Pages build did not include the website index.html.");
    }
    return copiedFiles;
}

if (require.main === module) {
    try {
        const files = buildPages();
        console.log(`Prepared ${files.length} public Pages assets in dist.`);
    } catch (error) {
        console.error("Pages static asset build failed:", error.message);
        process.exitCode = 1;
    }
}

module.exports = {
    buildPages,
    isPrivateAssetPath,
    isPublicAssetPath,
    validatePagesFunctionSources
};
