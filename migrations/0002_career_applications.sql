CREATE TABLE IF NOT EXISTS career_applications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT NOT NULL,
    address TEXT NOT NULL,
    qualification TEXT NOT NULL,
    experience TEXT NOT NULL,
    applied_position TEXT NOT NULL,
    resume_url TEXT NOT NULL DEFAULT '',
    cover_letter TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'new'
        CHECK (status IN ('new', 'contacted', 'closed')),
    submitted_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS career_applications_submitted_at
    ON career_applications(submitted_at DESC);
