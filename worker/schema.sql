-- OIML resolutions / meetings service — D1 schema.
-- Apply before loading the ingest snapshot from worker/scripts/ingest.mjs.

CREATE TABLE IF NOT EXISTS meetings (
  urn TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  ordinal INTEGER,
  type TEXT,
  status TEXT,
  committee_code TEXT,
  title_eng TEXT,
  title_fra TEXT,
  scheduled_start TEXT,
  scheduled_end TEXT,
  year INTEGER,
  city TEXT,
  country_code TEXT,
  agenda_json TEXT NOT NULL DEFAULT '[]',
  decisions_json TEXT NOT NULL DEFAULT '[]',
  minutes_json TEXT NOT NULL DEFAULT '[]',
  payload TEXT NOT NULL DEFAULT '{}',
  search_text TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS resolutions (
  urn TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  body TEXT NOT NULL,
  identifier TEXT,
  prefix TEXT,
  number TEXT,
  doi TEXT,
  agenda_item TEXT,
  date_decided TEXT,
  year INTEGER,
  kind TEXT,
  status TEXT,
  title_eng TEXT,
  title_fra TEXT,
  subject_eng TEXT,
  subject_fra TEXT,
  action_types TEXT NOT NULL DEFAULT '[]',
  meeting_urn TEXT,
  source_file TEXT,
  payload TEXT NOT NULL DEFAULT '{}',
  search_text TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_resolutions_body ON resolutions(body);
CREATE INDEX IF NOT EXISTS idx_resolutions_year ON resolutions(year);
CREATE INDEX IF NOT EXISTS idx_resolutions_status ON resolutions(status);
CREATE INDEX IF NOT EXISTS idx_resolutions_meeting ON resolutions(meeting_urn);
CREATE INDEX IF NOT EXISTS idx_meetings_body ON meetings(body);
CREATE INDEX IF NOT EXISTS idx_meetings_year ON meetings(year);
CREATE INDEX IF NOT EXISTS idx_meetings_status ON meetings(status);
