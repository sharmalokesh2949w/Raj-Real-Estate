# Cloudflare Pages CMS: setup, migration, and operations

## Architecture

- The existing HTML, CSS, JavaScript, images, project detail pages, and the `Propertys/` page are copied without changing their relative paths into the allowlisted `dist/` Pages output.
- `functions/` is deployed by Cloudflare Pages as Functions; it is not copied into the public static output.
- Pages Functions use the `DB` D1 binding. Preview uses `raj-real-estate-preview`; Production uses the separate `raj-real-estate-production` database.
- GitHub Contents API image uploads use the server-side `GITHUB_TOKEN` secret and write to `uploads/`. The public image becomes available after the resulting GitHub commit is deployed.
- There is no Render, R2, Firebase, or Supabase runtime dependency.

## Build and local testing

Install the project's dependencies, then run:

```powershell
npm run build:pages
npm run test
npm run test:pages
npm run dev
```

`npm run build:pages` copies only the explicit public file/directory allowlist into `dist/`. It excludes `.env`, `.dev.vars`, local databases, scripts, migrations, tests, package files, `node_modules`, and other repository files. `dist/` is generated and ignored by Git.

The default/local binding and the explicit Preview environment use the Preview D1 database. The Production environment uses its separately configured Production D1 binding; it cannot fall back to Preview.

The local Pages integration test creates a temporary local D1 database, seeds synthetic test-only records, and deletes that temporary state when it exits. It does not import the local CMS database, access remote D1, or write to GitHub or other external services.

## D1 data and migrations

The importer currently expects 11 projects, 7 managed pages, 2 blog posts, 5 settings, and 0 inquiries in its SQLite source. These are importer guard values, not verified counts for the current source or either D1 database. The importer requires all five source tables (`cms_projects`, `cms_pages`, `cms_blog_posts`, `cms_settings`, and `inquiries`). A missing table, empty required content table, or count mismatch aborts before target queries. Reconcile the source inventory and update the guard values only after reviewing a current, private source snapshot.

Project image backfill fills only empty `layout_image` and `map_image` fields from the existing static project pages; existing non-empty image paths, card images, galleries, and other content remain unchanged. The Sankalp Villa detail page has no separate layout image, so it uses the existing Sankalp township map at `/images/sankalp/map.png`.

The SQLite importer supports local, Preview, and explicitly selected Production targets:

- Reads the source database read-only.
- Excludes administrator accounts, password hashes/salts, sessions, login attempts, and rate-limit state.
- Imports only the five public settings keys: `officeAddress`, `phone`, `whatsapp`, `email`, and `businessHours`. Unknown/private keys and recognized credential-shaped values abort the import without logging the setting value.
- Requires all five expected source tables and the reviewed record counts above; missing tables and count mismatches are reported, and no import is attempted.
- Validates required fields and duplicate source keys before target writes.
- Preflights Production records for conflicts before any insert.
- Skips identical existing records.
- Uses insert-only SQL; it never updates or deletes existing records.
- Defaults Production to dry-run. Production writes require the separate `--apply` flag.
- Stops on a failed insert and reports inserted, skipped, conflicting, failed, pending, deferred, reconciled, and partial-import counts. Rerun a dry-run to reconcile before retrying; completed identical rows are skipped.

Cloudflare's account catalog lists `raj-real-estate-production` as `3d397e97-2db9-4d46-a2b6-77084ead2cec`, but the Pages Production `DB` binding, Production migration history, schema, rows, and administrator records have not been verified by this code release. A previous D1 catalog response reported zero tables; that metadata is not proof that the database or migration history is empty. The Production importer checks the local `wrangler.jsonc` target and remote database identity before it runs, but it does not verify the production schema migration history.

The only migration files in this release are the local scrypt-compatible set, applied in order:

1. `migrations/0001_cms_schema.sql` creates `admins`, `cms_sessions`, `cms_login_attempts`, `cms_pages`, `cms_projects`, `cms_settings`, `cms_blog_posts`, `inquiries`, and `api_rate_limits`, plus the session, project, blog, and inquiry indexes.
2. `migrations/0002_career_applications.sql` creates `career_applications` and its submitted-time index.

Do not mix these migrations with the Preview branch's PBKDF2 implementation or its different migration files, even where filenames match. Before applying anything to Production, verify its binding and `d1_migrations` history, inspect existing table/column/index definitions, and reconcile any already-present schema. `CREATE TABLE IF NOT EXISTS` does not repair an existing incompatible table.

Before any authorized Production import, create and verify a private database export outside the repository. Run this from the repository root in PowerShell. This example contacts Production and must not be run without approval. It reserves a new, GUID-named directory and refuses to use an existing backup path:

```powershell
$backupDirectory = Join-Path $env:TEMP ("raj-real-estate-production-" + [guid]::NewGuid().ToString("N"))
if (Test-Path -LiteralPath $backupDirectory) { throw "Backup directory already exists; do not overwrite it." }
New-Item -ItemType Directory -Path $backupDirectory -ErrorAction Stop | Out-Null
$backup = Join-Path $backupDirectory "production.sql"
if (Test-Path -LiteralPath $backup) { throw "Backup file already exists; do not overwrite it." }
$wrangler = Join-Path (Get-Location) "node_modules\.bin\wrangler.cmd"
if (-not (Test-Path -LiteralPath $wrangler -PathType Leaf)) { throw "Local Wrangler executable was not found." }

& $wrangler d1 export raj-real-estate-production --remote --env production --output $backup
$exportExitCode = $LASTEXITCODE
if ($exportExitCode -ne 0) { throw "Wrangler export failed with exit code $exportExitCode. Do not use this backup." }
if (-not (Test-Path -LiteralPath $backup -PathType Leaf)) { throw "D1 export did not create a backup file." }
$backupItem = Get-Item -LiteralPath $backup -ErrorAction Stop
if ($backupItem.Length -le 0) { throw "D1 export created an empty backup file." }
$backupStream = $null
try {
    $backupStream = [System.IO.File]::Open(
        $backup,
        [System.IO.FileMode]::Open,
        [System.IO.FileAccess]::Read,
        [System.IO.FileShare]::Read
    )
    if (-not $backupStream.CanRead -or $backupStream.ReadByte() -lt 0) {
        throw "The backup file could not be read."
    }
}
finally {
    if ($null -ne $backupStream) { $backupStream.Dispose() }
}
Write-Host "Backup exists, is non-empty, and is readable: $backup"
```

The script fails on a nonzero Wrangler exit status, missing/empty output, or an unreadable file. It does not delete a failed or partial output; leave it private and do not treat it as a valid backup. Keep the verified export private; it can contain personal enquiry data. Do not put it in Git or the Pages build output. Inspect the SQL export and confirm it is a complete, usable backup before proceeding; the file checks above do not prove that a restore will succeed.

The Production dry-run verifies the target and reads existing keys, but performs no SQL writes. It is not a substitute for checking migration history, reviewing a backup, or reconciling source counts:

```powershell
npm run d1:import:production:dry-run
```

Review the full report. Do not apply if there are duplicate source keys, missing required values, conflicts, failed reads, or an unexpected target. Only after separately approving the report and confirming the backup, run:

```powershell
npm run d1:import:production:apply
```

This command is the only Production importer write path. It inserts only records not already present; conflicts abort all inserts. If it stops after a partial import, preserve the report, rerun the dry-run to reconcile, and investigate before another apply. There is no automatic rollback.

Preview remains separate and the existing remote command targets Preview only:

```powershell
npm run d1:migrate:remote
npm run d1:import:remote
```

Never use these Preview commands for Production. No remote migration, export, or import was run as part of this local code change.

## Cloudflare Pages configuration

For the Pages project `raj-real-estate`, configure the Git build:

| Setting | Value |
|---|---|
| Build command | `npm run build:pages` |
| Build output directory | `dist` |
| Production D1 binding | `DB` → `raj-real-estate-production` / `3d397e97-2db9-4d46-a2b6-77084ead2cec` |
| Preview D1 binding | `DB` → `raj-real-estate-preview` / `95ff6066-79bf-4a7b-bbbb-2b67a13948ee` |

The repository's `wrangler.jsonc` keeps the default/local and Preview `DB` binding on the Preview database and the explicit Production environment on the Production database. Cloudflare's live Pages settings are separate deployment metadata and were not changed or verified by this code release. Before any deployment, verify `DB` separately in the Pages Preview and Production environments; never select the Preview database for Production.

Configure these values as separate encrypted secrets in both Preview and Production as appropriate:

| Secret | Purpose |
|---|---|
| `GITHUB_TOKEN` | Encrypted server-side secret for GitHub Contents API image uploads, replacements, and deletions. Use a fine-grained token restricted to `sharmalokesh2949w/Raj-Real-Estate` with only the required Contents read/write permission. |

Set each secret in **Workers & Pages → Pages project → Settings → Variables and Secrets**, in the correct environment. Never put secret values in `wrangler.jsonc`, `wrangler.local.jsonc`, `.env.example`, browser code, logs, or Git. `DB` is a D1 binding, not a secret. `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH`, and `GITHUB_UPLOAD_DIR` are non-secret configuration values. Preview image writes target `cms-production-fix-2026-12-02`; Production image writes target `main`. Image writes create repository commits, so confirm the environment-specific branch before enabling uploads. If `GITHUB_BRANCH` is unset, image storage is disabled.

GitHub image writes require Contents read/write access to the configured repository and branch. The API validates PNG/JPEG/GIF/WebP signatures and limits images to 5 MB. New files are placed in `/uploads/`; replacements require the existing GitHub SHA; deletion is refused while CMS content references the file. Do not test uploads until the GitHub secret and target branch are deliberately configured.

## CMS and first administrator

The admin UI is served at `/admin/`. Pages Functions protect admin APIs with scrypt password verification, hashed session tokens, `HttpOnly; Secure; SameSite=Strict` cookies, same-origin checks for mutations, and login rate limiting. Unauthenticated admin API requests return `401`.

Public enquiry and contact forms are stored in D1's `inquiries` table. Career form submissions are stored in `career_applications`, including name, phone, email, address, qualification, experience, applied position, resume URL, and cover letter. Authenticated administrators can search applications and update their status in the Careers module. The local Express adapter uses the same fields in its local SQLite database. Legacy Google Sheets records, if any, are not imported, deleted, or otherwise changed by this code update.

The importer excludes admin accounts, hashes, sessions, login attempts, and rate-limit state. Whether an administrator already exists in the source or Production D1 is unverified. Local, Preview, and Production administrators are separate. The `npm run admin:create:remote` helper targets Preview only. The Production-only `npm run admin:create:production` helper verifies the configured Production database, prompts for an email and hidden password twice, checks for an exact-email duplicate, and inserts without updating or deleting an existing account. It creates a new administrator; it does not migrate or reset an existing account. Do not run it until the Production schema, existing admin records, and authorized account identity have been verified and a separate operation is approved. The selected password must be supplied by the administrator; this code does not invent credentials.

### Read-only Production preflight

After separate authorization to perform read-only checks, use the exact Production database and inspect only metadata/schema and aggregate counts. Do not print administrator emails, password hashes, enquiry data, or secret values:

```powershell
npx wrangler d1 info raj-real-estate-production --env production --json
npx wrangler d1 migrations list raj-real-estate-production --remote --env production
npx wrangler d1 execute raj-real-estate-production --remote --env production --command "SELECT name, type FROM sqlite_master WHERE type IN ('table', 'index') ORDER BY type, name" --json
```

Only after confirming the schema is compatible, the migration history is understood, and a private backup is verified should an operator consider the two migrations in order. If tables or migration records already exist, stop and reconcile them first; do not reset migration history or drop/replace tables. After migration, verify required tables/indexes and use aggregate-only checks to confirm administrator presence before deciding whether provisioning is necessary.

### Backup and rollback

Before any authorized Production write, make and privately verify a D1 export using the backup procedure above. Keep the export outside the repository and `dist/`; it can contain personal data. If deployment fails, restore service code by reverting/redeploying the previous static release while leaving additive D1 schema/data intact. Do not roll back by dropping tables or deleting rows. Correct schema issues with a reviewed forward migration; a backup is recovery protection, not permission to overwrite the live database.

## Historical Apps Script deployment

The application no longer calls Google Sheets or Google Apps Script, and `GOOGLE_SCRIPT_URL` is not a required application secret. This code release does not inspect or change `.env` or address any previously exposed credentials. The previously configured Apps Script URL was reported as exposed. Removing the application integration does not revoke that external deployment.

If the old deployment is still active, revoke it separately:

1. Open the Apps Script project that owns the old web-app deployment.
2. Select **Deploy → Manage deployments** and identify the exposed deployment without sharing or copying its URL.
3. Archive or revoke it and verify it no longer accepts requests. Do not create a replacement deployment or configure a Cloudflare URL secret for this application.

The old deployment's revocation status has not been verified by this code change. Rotate any credentials that may have been stored there.

## Routes and content preservation

The build keeps every existing root HTML page, all 12 project HTML files, all checked-in `css/`, `js/`, and image assets, `Propertys/`, the admin UI, `_redirects`, `CNAME`, and the CMS project template at their original relative paths. Pages Functions serve the clean project and blog routes; legacy project `.html` paths redirect while retaining query strings. `/projects/navimumbai` redirects to `/projects/navi-mumbai` and preserves its query string.

No frontend design, text, navigation, project content, or checked-in image was changed for this migration. The Production HEAD navbar contains Home, About Us, Projects, Why Us, and Blog, but no city links. A legacy integration-test assertion expects Navi Mumbai and Jaipur links in that navbar and remains a known baseline mismatch; this release preserves the existing navigation while testing city project routes and categories separately.

## Deployment checklist

1. Review the changed-file list and ensure `.env`, `.dev.vars`, database files, and generated `dist/` are not staged.
2. Push only to a reviewed feature branch; do not push secrets. Any credentials that may have been stored in `.env` require separate rotation or revocation; this release does not touch that file.
3. Configure the Preview `DB` binding and Preview secrets in Cloudflare. Do not configure Production to use the Preview database.
4. Run the Git-connected Pages Preview build and test public pages, clean/legacy project routes, `/api/health`, published APIs, admin login/session/logout, CRUD, forms, and rate limits.
5. Revoke the historical Apps Script deployment if it remains active; the website no longer depends on it.
6. Review and separately authorize the additive career-applications D1 migration for Preview and Production before deploying the updated CMS.
7. Confirm the Production D1 binding and schema, create a private export backup, and review the importer dry-run before any separately authorized data import.
8. Test Production-only configuration without changing DNS or switching traffic. Production readiness is not established by local tests alone.

Do not deploy to Production, run remote migrations/imports, push, or change DNS until the required account access, database, secrets, and approval are in place.
