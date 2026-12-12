ALTER TABLE cms_blog_posts
    ADD COLUMN author TEXT NOT NULL DEFAULT 'Raj Real Estate';
ALTER TABLE cms_blog_posts
    ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE cms_blog_posts
    ADD COLUMN seo_title TEXT NOT NULL DEFAULT '';
ALTER TABLE cms_blog_posts
    ADD COLUMN seo_description TEXT NOT NULL DEFAULT '';
ALTER TABLE cms_blog_posts
    ADD COLUMN canonical_url TEXT NOT NULL DEFAULT '';
ALTER TABLE cms_blog_posts
    ADD COLUMN social_title TEXT NOT NULL DEFAULT '';
ALTER TABLE cms_blog_posts
    ADD COLUMN social_description TEXT NOT NULL DEFAULT '';
ALTER TABLE cms_blog_posts
    ADD COLUMN social_image TEXT NOT NULL DEFAULT '';
ALTER TABLE cms_blog_posts
    ADD COLUMN content_json TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS cms_blog_slug_locks (
    slug TEXT PRIMARY KEY,
    locked_at TEXT NOT NULL
);

INSERT OR IGNORE INTO cms_blog_slug_locks (slug, locked_at)
SELECT slug, published_at
FROM cms_blog_posts
WHERE status = 'published';

CREATE TRIGGER IF NOT EXISTS cms_blog_slug_lock_before_insert
BEFORE INSERT ON cms_blog_posts
WHEN EXISTS (
    SELECT 1 FROM cms_blog_slug_locks WHERE slug = NEW.slug
)
BEGIN
    SELECT RAISE(ABORT, 'BLOG_SLUG_RESERVED');
END;

CREATE TRIGGER IF NOT EXISTS cms_blog_slug_lock_before_rename
BEFORE UPDATE OF slug ON cms_blog_posts
WHEN NEW.slug <> OLD.slug AND (
    EXISTS (SELECT 1 FROM cms_blog_slug_locks WHERE slug = OLD.slug) OR
    EXISTS (SELECT 1 FROM cms_blog_slug_locks WHERE slug = NEW.slug)
)
BEGIN
    SELECT RAISE(ABORT, 'BLOG_SLUG_RESERVED');
END;

CREATE TRIGGER IF NOT EXISTS cms_blog_slug_lock_after_publish_insert
AFTER INSERT ON cms_blog_posts
WHEN NEW.status = 'published'
BEGIN
    INSERT INTO cms_blog_slug_locks (slug, locked_at)
    VALUES (NEW.slug, NEW.published_at);
END;

CREATE TRIGGER IF NOT EXISTS cms_blog_slug_lock_after_publish_update
AFTER UPDATE OF status ON cms_blog_posts
WHEN NEW.status = 'published'
BEGIN
    INSERT OR IGNORE INTO cms_blog_slug_locks (slug, locked_at)
    VALUES (NEW.slug, NEW.published_at);
END;
