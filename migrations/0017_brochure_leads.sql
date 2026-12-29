-- Additive. Which brochure an enquiry asked for, and the short-lived passes that let that visitor download it.
ALTER TABLE inquiries ADD COLUMN brochure_file TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS brochure_passes (
    token_hash TEXT PRIMARY KEY,
    inquiry_id INTEGER NOT NULL REFERENCES inquiries(id),
    project_slug TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    downloads INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS brochure_passes_inquiry ON brochure_passes(inquiry_id);
