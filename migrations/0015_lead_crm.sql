-- Additive. inquiries.status keeps its three values; lead_stage holds the seven stages.
ALTER TABLE inquiries ADD COLUMN lead_stage TEXT NOT NULL DEFAULT 'new';
ALTER TABLE inquiries ADD COLUMN country_code TEXT NOT NULL DEFAULT '';
ALTER TABLE inquiries ADD COLUMN phone_digits TEXT NOT NULL DEFAULT '';
ALTER TABLE inquiries ADD COLUMN project_slug TEXT NOT NULL DEFAULT '';
ALTER TABLE inquiries ADD COLUMN location TEXT NOT NULL DEFAULT '';
ALTER TABLE inquiries ADD COLUMN landing_page TEXT NOT NULL DEFAULT '';
ALTER TABLE inquiries ADD COLUMN referrer TEXT NOT NULL DEFAULT '';
ALTER TABLE inquiries ADD COLUMN utm_source TEXT NOT NULL DEFAULT '';
ALTER TABLE inquiries ADD COLUMN utm_medium TEXT NOT NULL DEFAULT '';
ALTER TABLE inquiries ADD COLUMN utm_campaign TEXT NOT NULL DEFAULT '';
ALTER TABLE inquiries ADD COLUMN utm_term TEXT NOT NULL DEFAULT '';
ALTER TABLE inquiries ADD COLUMN utm_content TEXT NOT NULL DEFAULT '';
ALTER TABLE inquiries ADD COLUMN click_id TEXT NOT NULL DEFAULT '';
ALTER TABLE inquiries ADD COLUMN first_visit_at TEXT NOT NULL DEFAULT '';
ALTER TABLE inquiries ADD COLUMN consent_text TEXT NOT NULL DEFAULT '';
ALTER TABLE inquiries ADD COLUMN consent_at TEXT NOT NULL DEFAULT '';
ALTER TABLE inquiries ADD COLUMN assigned_to INTEGER;
ALTER TABLE inquiries ADD COLUMN follow_up_on TEXT NOT NULL DEFAULT '';
ALTER TABLE inquiries ADD COLUMN submit_key TEXT NOT NULL DEFAULT '';
ALTER TABLE inquiries ADD COLUMN notify_status TEXT NOT NULL DEFAULT '';
ALTER TABLE inquiries ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';
UPDATE inquiries SET lead_stage = CASE status WHEN 'closed' THEN 'closed_old' ELSE status END;
UPDATE inquiries SET phone_digits = replace(replace(replace(replace(replace(replace(phone, ' ', ''), '-', ''), '+', ''), '(', ''), ')', ''), '.', '');
CREATE UNIQUE INDEX IF NOT EXISTS inquiries_submit_key ON inquiries(submit_key) WHERE submit_key <> '';
CREATE INDEX IF NOT EXISTS inquiries_phone_digits ON inquiries(phone_digits);
CREATE TABLE IF NOT EXISTS inquiry_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    inquiry_id INTEGER NOT NULL REFERENCES inquiries(id),
    kind TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    author TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS inquiry_events_inquiry ON inquiry_events(inquiry_id, id DESC);
ALTER TABLE career_applications ADD COLUMN notes TEXT NOT NULL DEFAULT '';
