-- Additive. The one account that exists today becomes Owner and must choose a new password at next login.
ALTER TABLE admins ADD COLUMN role TEXT NOT NULL DEFAULT 'sales';
ALTER TABLE admins ADD COLUMN name TEXT NOT NULL DEFAULT '';
ALTER TABLE admins ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE admins ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 1;
ALTER TABLE admins ADD COLUMN last_login_at TEXT NOT NULL DEFAULT '';
UPDATE admins SET role = 'owner';
CREATE TABLE IF NOT EXISTS cms_activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    author TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL,
    subject TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
