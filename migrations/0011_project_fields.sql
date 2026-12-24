-- Additive. Existing project columns and values stay as they are.
ALTER TABLE cms_projects ADD COLUMN uid TEXT NOT NULL DEFAULT '';
ALTER TABLE cms_projects ADD COLUMN city TEXT NOT NULL DEFAULT '';
ALTER TABLE cms_projects ADD COLUMN property_type TEXT NOT NULL DEFAULT '';
ALTER TABLE cms_projects ADD COLUMN developer_name TEXT NOT NULL DEFAULT '';
ALTER TABLE cms_projects ADD COLUMN rera_number TEXT NOT NULL DEFAULT '';
ALTER TABLE cms_projects ADD COLUMN rera_status TEXT NOT NULL DEFAULT '';
ALTER TABLE cms_projects ADD COLUMN rera_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE cms_projects ADD COLUMN rera_document TEXT NOT NULL DEFAULT '';
ALTER TABLE cms_projects ADD COLUMN hold_note TEXT NOT NULL DEFAULT '';
ALTER TABLE cms_projects ADD COLUMN approved_at TEXT NOT NULL DEFAULT '';
ALTER TABLE cms_projects ADD COLUMN approved_by TEXT NOT NULL DEFAULT '';
ALTER TABLE cms_projects ADD COLUMN archived_at TEXT NOT NULL DEFAULT '';
ALTER TABLE cms_projects ADD COLUMN data_json TEXT NOT NULL DEFAULT '{}';
UPDATE cms_projects SET uid = lower(hex(randomblob(8))) WHERE uid = '';
CREATE UNIQUE INDEX IF NOT EXISTS cms_projects_uid ON cms_projects(uid) WHERE uid <> '';
