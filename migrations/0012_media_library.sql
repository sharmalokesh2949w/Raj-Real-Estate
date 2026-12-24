-- Additive. Files are kept in R2 when it is connected, otherwise in cms_media_chunks.
CREATE TABLE IF NOT EXISTS cms_media (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    path TEXT NOT NULL UNIQUE,
    filename TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL DEFAULT 0,
    alt TEXT NOT NULL DEFAULT '',
    caption TEXT NOT NULL DEFAULT '',
    project_slug TEXT NOT NULL DEFAULT '',
    storage TEXT NOT NULL DEFAULT 'd1' CHECK (storage IN ('d1', 'r2', 'site')),
    version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cms_media_chunks (
    media_id INTEGER NOT NULL REFERENCES cms_media(id) ON DELETE CASCADE,
    n INTEGER NOT NULL,
    data BLOB NOT NULL,
    PRIMARY KEY (media_id, n)
);
