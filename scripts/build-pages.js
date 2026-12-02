const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const outputDirectory = path.join(root, "dist");
const manifestPath = path.join(root, ".pages-build-manifest.json");
const rootFiles = [
    "index.html",
    "about.html",
    "why-us.html",
    "projects.html",
    "career.html",
    "contact.html",
    "blog.html",
    "blog-post.html",
    "privacypolicy.html",
    "404.html",
    "CNAME",
    "_redirects",
    "_headers",
    "robots.txt",
    "sitemap.xml",
    "site.webmanifest"
];
const requiredDirectories = ["admin", "css", "images", "projects", "Propertys"];
const requiredFiles = [
    "index.html",
    "about.html",
    "why-us.html",
    "projects.html",
    "career.html",
    "contact.html",
    "blog.html",
    "blog-post.html",
    "privacypolicy.html",
    "404.html",
    "CNAME",
    "_redirects",
    "admin/index.html",
    "admin/admin.css",
    "admin/admin.js",
    "css/custom.css",
    "images/logo.png",
    "images/favicon.jpg",
    "cms/project-template.html",
    "Propertys/index.html",
    "projects/aerocrystal.html",
    "projects/happy-aerocity.html",
    "projects/heritage.html",
    "projects/navimumbai.html",
    "projects/neelkanth-nagar.html",
    "projects/riyasat-bliss.html",
    "projects/riyasat-ecopark.html",
    "projects/riyasat-montera.html",
    "projects/riyasat-paradise-ii.html",
    "projects/riyasat-royalcrest.html",
    "projects/riyasatsankalpvilla.html",
    "projects/the-riyasat-sankalp.html"
];
const publicDirectories = {
    css: new Set([".css"]),
    js: new Set([".js"]),
    images: new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".ico"]),
    projects: new Set([".html"]),
    Propertys: new Set([".html", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"]),
    admin: new Set([".html", ".css", ".js", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"]),
    uploads: new Set([".png", ".jpg", ".jpeg", ".gif", ".webp"])
};

function assertSafeRelativePath(relativePath) {
    if (path.isAbsolute(relativePath) || relativePath.split(/[\\/]/).includes("..")) {
        throw new Error(`Refusing to copy an unsafe public path: ${relativePath}`);
    }
}

function copyFile(relativePath, stageDirectory, allowedExtensions) {
    assertSafeRelativePath(relativePath);
    const sourcePath = path.join(root, relativePath);
    const stat = fs.lstatSync(sourcePath);
    if (!stat.isFile()) throw new Error(`Public asset is not a regular file: ${relativePath}`);
    if (allowedExtensions && !allowedExtensions.has(path.extname(relativePath).toLowerCase())) {
        throw new Error(`Public asset type is not allowed: ${relativePath}`);
    }
    const destinationPath = path.join(stageDirectory, relativePath);
    fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
    fs.copyFileSync(sourcePath, destinationPath);
}

function copyDirectory(relativeDirectory, stageDirectory, allowedExtensions) {
    const sourceDirectory = path.join(root, relativeDirectory);
    if (!fs.existsSync(sourceDirectory)) return;
    const stat = fs.lstatSync(sourceDirectory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
        throw new Error(`Public asset directory must be a regular directory: ${relativeDirectory}`);
    }
    for (const entry of fs.readdirSync(sourceDirectory, { withFileTypes: true })) {
        const relativePath = path.join(relativeDirectory, entry.name);
        if (entry.isSymbolicLink()) {
            throw new Error(`Symbolic links are not allowed in the Pages asset tree: ${relativePath}`);
        }
        if (entry.isDirectory()) {
            copyDirectory(relativePath, stageDirectory, allowedExtensions);
        } else if (entry.isFile() && !entry.name.startsWith(".")) {
            if (!allowedExtensions.has(path.extname(entry.name).toLowerCase())) {
                throw new Error(`Unsupported file in the public asset tree: ${relativePath}`);
            }
            copyFile(relativePath, stageDirectory, allowedExtensions);
        }
    }
}

function validateRequiredPublicInputs() {
    for (const relativeDirectory of requiredDirectories) {
        const directoryPath = path.join(root, relativeDirectory);
        if (!fs.existsSync(directoryPath) ||
            !fs.lstatSync(directoryPath).isDirectory() ||
            fs.lstatSync(directoryPath).isSymbolicLink()) {
            throw new Error(`Required public directory is missing or unsafe: ${relativeDirectory}`);
        }
    }

    for (const relativePath of requiredFiles) {
        const filePath = path.join(root, relativePath);
        if (!fs.existsSync(filePath)) {
            throw new Error(`Required public file is missing: ${relativePath}`);
        }
        if (!fs.lstatSync(filePath).isFile()) {
            throw new Error(`Required public file is not a regular file: ${relativePath}`);
        }
    }

    const allowedRootPages = new Set(
        rootFiles.filter(relativePath => path.extname(relativePath).toLowerCase() === ".html")
    );
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        if (entry.isFile() &&
            !entry.name.startsWith(".") &&
            path.extname(entry.name).toLowerCase() === ".html" &&
            !allowedRootPages.has(entry.name)) {
            throw new Error(`Root website page is not in the Pages allowlist: ${entry.name}`);
        }
    }
}

function collectRelativeFiles(directory, relativeDirectory = "") {
    if (!fs.existsSync(directory)) return [];
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        const relativePath = path.join(relativeDirectory, entry.name).replace(/\\/g, "/");
        const fullPath = path.join(directory, entry.name);
        if (entry.isSymbolicLink()) {
            throw new Error(`Symbolic links are not allowed in the Pages output: ${relativePath}`);
        }
        return entry.isDirectory()
            ? collectRelativeFiles(fullPath, relativePath)
            : entry.isFile()
                ? [relativePath]
                : [];
    });
}

function readPreviousManifest() {
    if (!fs.existsSync(manifestPath)) return [];
    let files;
    try {
        files = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    } catch {
        throw new Error("The generated Pages build manifest is invalid; inspect it before rebuilding.");
    }
    if (!Array.isArray(files) || files.some(relativePath =>
        typeof relativePath !== "string" ||
        path.isAbsolute(relativePath) ||
        relativePath.split(/[\\/]/).includes("..")
    )) {
        throw new Error("The generated Pages build manifest contains an unsafe path.");
    }
    return files;
}

function buildPages() {
    validateRequiredPublicInputs();
    if (fs.existsSync(outputDirectory) && fs.lstatSync(outputDirectory).isSymbolicLink()) {
        throw new Error("The Pages output directory must not be a symbolic link.");
    }
    const stageDirectory = fs.mkdtempSync(path.join(root, ".pages-build-"));
    try {
        for (const relativePath of rootFiles) {
            const sourcePath = path.join(root, relativePath);
            if (fs.existsSync(sourcePath)) copyFile(relativePath, stageDirectory);
        }
        copyFile("cms/project-template.html", stageDirectory);
        for (const [relativeDirectory, extensions] of Object.entries(publicDirectories)) {
            copyDirectory(relativeDirectory, stageDirectory, extensions);
        }

        const files = [];
        const collectFiles = directory => {
            for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
                const fullPath = path.join(directory, entry.name);
                if (entry.isDirectory()) collectFiles(fullPath);
                else files.push(path.relative(stageDirectory, fullPath));
            }
        };
        collectFiles(stageDirectory);
        const expectedFiles = new Set(files.map(relativePath => relativePath.replace(/\\/g, "/")));
        const previousFiles = new Set(readPreviousManifest());
        if (fs.existsSync(outputDirectory)) {
            const existingFiles = collectRelativeFiles(outputDirectory);
            const unexpectedFiles = existingFiles.filter(relativePath =>
                !expectedFiles.has(relativePath) && !previousFiles.has(relativePath)
            );
            if (unexpectedFiles.length) {
                throw new Error(
                    `Unexpected files exist in dist; review before rebuilding: ${unexpectedFiles.join(", ")}`
                );
            }
            for (const relativePath of existingFiles) {
                if (previousFiles.has(relativePath) && !expectedFiles.has(relativePath)) {
                    fs.unlinkSync(path.join(outputDirectory, relativePath));
                }
            }
        } else {
            fs.mkdirSync(outputDirectory, { recursive: true });
        }
        fs.cpSync(stageDirectory, outputDirectory, { recursive: true });
        fs.rmSync(stageDirectory, { recursive: true, force: true });
        const actualFiles = collectRelativeFiles(outputDirectory);
        if (actualFiles.length !== expectedFiles.size ||
            actualFiles.some(relativePath => !expectedFiles.has(relativePath))) {
            throw new Error("The generated Pages output does not match the public allowlist.");
        }
        fs.writeFileSync(
            manifestPath,
            `${JSON.stringify([...expectedFiles].sort(), null, 2)}\n`,
            { encoding: "utf8" }
        );
        console.log(`Built ${files.length} allowlisted Pages assets into dist.`);
    } catch (error) {
        fs.rmSync(stageDirectory, { recursive: true, force: true });
        throw error;
    }
}

if (require.main === module) {
    try {
        buildPages();
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}

module.exports = { buildPages, publicDirectories, rootFiles };
