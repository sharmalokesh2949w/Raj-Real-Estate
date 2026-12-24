-- Additive. Scheduling uses scheduled_for; archiving uses archived_at. Nothing is deleted.
ALTER TABLE cms_blog_posts ADD COLUMN uid TEXT NOT NULL DEFAULT '';
ALTER TABLE cms_blog_posts ADD COLUMN author TEXT NOT NULL DEFAULT 'Raj Real Estate';
ALTER TABLE cms_blog_posts ADD COLUMN featured INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cms_blog_posts ADD COLUMN scheduled_for TEXT NOT NULL DEFAULT '';
ALTER TABLE cms_blog_posts ADD COLUMN archived_at TEXT NOT NULL DEFAULT '';
ALTER TABLE cms_blog_posts ADD COLUMN locked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cms_blog_posts ADD COLUMN data_json TEXT NOT NULL DEFAULT '{}';
UPDATE cms_blog_posts SET uid = lower(hex(randomblob(8))) WHERE uid = '';
UPDATE cms_blog_posts SET locked = 1 WHERE status = 'published';
CREATE UNIQUE INDEX IF NOT EXISTS cms_blog_posts_uid ON cms_blog_posts(uid) WHERE uid <> '';
CREATE TABLE IF NOT EXISTS cms_categories (
    kind TEXT NOT NULL CHECK (kind IN ('project', 'blog')),
    name TEXT NOT NULL,
    slug TEXT NOT NULL,
    intro TEXT NOT NULL DEFAULT '',
    seo_title TEXT NOT NULL DEFAULT '',
    seo_description TEXT NOT NULL DEFAULT '',
    image TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (kind, slug)
);
