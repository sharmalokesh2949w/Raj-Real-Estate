CREATE TABLE IF NOT EXISTS cms_dynamic_pages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE COLLATE NOCASE,
    sections_json TEXT NOT NULL DEFAULT '[]',
    featured_image TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'published')),
    seo_title TEXT NOT NULL DEFAULT '',
    meta_description TEXT NOT NULL DEFAULT '',
    canonical_url TEXT NOT NULL DEFAULT '',
    social_title TEXT NOT NULL DEFAULT '',
    social_description TEXT NOT NULL DEFAULT '',
    social_image TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    published_at TEXT,
    created_by INTEGER REFERENCES admins(id),
    updated_by INTEGER REFERENCES admins(id)
);

CREATE INDEX IF NOT EXISTS cms_dynamic_pages_status_slug
    ON cms_dynamic_pages(status, slug);
