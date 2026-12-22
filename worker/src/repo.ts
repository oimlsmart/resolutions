import {
  escapeLike,
  tokenizeQuery,
  urnAliases,
  type MeetingQuery,
  type ResolutionQuery,
  type SqlDatabase,
  type SqlValue,
} from "./query.ts";

const RES_LIST_COLUMNS = `r.urn, r.slug, r.body, r.identifier, r.prefix, r.number, r.doi,
  r.agenda_item, r.date_decided, r.year, r.kind, r.status, r.title_eng,
  r.title_fra, r.subject_eng, r.subject_fra, r.action_types, r.meeting_urn,
  r.source_file`;

const MEET_LIST_COLUMNS = `m.urn, m.body, m.ordinal, m.type, m.status,
  m.committee_code, m.title_eng, m.title_fra, m.scheduled_start,
  m.scheduled_end, m.year, m.city, m.country_code, m.agenda_json,
  m.decisions_json, m.minutes_json`;

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string") return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

function summaryResolution(row: Record<string, unknown>): Record<string, unknown> {
  return {
    urn: row.urn,
    slug: row.slug,
    body: row.body,
    identifier: row.identifier,
    prefix: row.prefix,
    number: row.number,
    doi: row.doi,
    agenda_item: row.agenda_item,
    date_decided: row.date_decided,
    year: row.year,
    kind: row.kind,
    status: row.status,
    title_eng: row.title_eng,
    title_fra: row.title_fra,
    subject_eng: row.subject_eng,
    subject_fra: row.subject_fra,
    action_types: parseJson<string[]>(row.action_types, []),
    meeting_urn: row.meeting_urn,
    source_file: row.source_file,
  };
}

function summaryMeeting(row: Record<string, unknown>): Record<string, unknown> {
  return {
    urn: row.urn,
    body: row.body,
    ordinal: row.ordinal,
    type: row.type,
    status: row.status,
    committee_code: row.committee_code,
    title_eng: row.title_eng,
    title_fra: row.title_fra,
    scheduled_start: row.scheduled_start,
    scheduled_end: row.scheduled_end,
    year: row.year,
    city: row.city,
    country_code: row.country_code,
  };
}

type Where = { sql: string; params: SqlValue[] };

function resolutionWhere(query: ResolutionQuery): Where {
  const conditions: string[] = [];
  const params: SqlValue[] = [];
  if (query.q) {
    for (const token of tokenizeQuery(query.q)) {
      conditions.push("r.search_text LIKE ? ESCAPE '\\'");
      params.push(`%${escapeLike(token)}%`);
    }
  }
  if (query.body) { conditions.push("r.body = ?"); params.push(query.body); }
  if (query.year !== undefined) { conditions.push("r.year = ?"); params.push(query.year); }
  if (query.action) {
    conditions.push("EXISTS (SELECT 1 FROM json_each(r.action_types) WHERE value = ?)");
    params.push(query.action);
  }
  if (query.status) { conditions.push("r.status = ?"); params.push(query.status); }
  if (query.meeting) { conditions.push("r.meeting_urn = ?"); params.push(query.meeting); }
  return { sql: conditions.length ? `WHERE ${conditions.join(" AND ")}` : "", params };
}

function meetingWhere(query: MeetingQuery): Where {
  const conditions: string[] = [];
  const params: SqlValue[] = [];
  if (query.q) {
    for (const token of tokenizeQuery(query.q)) {
      conditions.push("m.search_text LIKE ? ESCAPE '\\'");
      params.push(`%${escapeLike(token)}%`);
    }
  }
  if (query.body) { conditions.push("m.body = ?"); params.push(query.body); }
  if (query.year !== undefined) { conditions.push("m.year = ?"); params.push(query.year); }
  if (query.status) { conditions.push("m.status = ?"); params.push(query.status); }
  return { sql: conditions.length ? `WHERE ${conditions.join(" AND ")}` : "", params };
}

async function facetMap(db: SqlDatabase, sql: string): Promise<Record<string, number>> {
  const rows = await db.prepare(sql).all<{ value: string | number | null; count: number }>();
  const out: Record<string, number> = {};
  for (const row of rows.results) {
    if (row.value === null || row.value === undefined || row.value === "") continue;
    out[String(row.value)] = Number(row.count);
  }
  return out;
}

export async function resolutionFacets(db: SqlDatabase): Promise<Record<string, Record<string, number>>> {
  const [body, year, status, action] = await Promise.all([
    facetMap(db, "SELECT body AS value, COUNT(*) AS count FROM resolutions GROUP BY body ORDER BY body"),
    facetMap(db, "SELECT year AS value, COUNT(*) AS count FROM resolutions WHERE year IS NOT NULL GROUP BY year ORDER BY year DESC"),
    facetMap(db, "SELECT COALESCE(status, 'unrecorded') AS value, COUNT(*) AS count FROM resolutions GROUP BY COALESCE(status, 'unrecorded') ORDER BY value"),
    facetMap(db, `SELECT je.value AS value, COUNT(*) AS count FROM resolutions r, json_each(r.action_types) je GROUP BY je.value ORDER BY count DESC, je.value ASC`),
  ]);
  return { body, year, status, action };
}

export async function meetingFacets(db: SqlDatabase): Promise<Record<string, Record<string, number>>> {
  const [body, year, status] = await Promise.all([
    facetMap(db, "SELECT body AS value, COUNT(*) AS count FROM meetings GROUP BY body ORDER BY body"),
    facetMap(db, "SELECT year AS value, COUNT(*) AS count FROM meetings WHERE year IS NOT NULL GROUP BY year ORDER BY year DESC"),
    facetMap(db, "SELECT COALESCE(status, 'unrecorded') AS value, COUNT(*) AS count FROM meetings GROUP BY COALESCE(status, 'unrecorded') ORDER BY value"),
  ]);
  return { body, year, status };
}

export async function listResolutions(db: SqlDatabase, query: ResolutionQuery) {
  const where = resolutionWhere(query);
  const totalRow = await db
    .prepare(`SELECT COUNT(*) AS total FROM resolutions r ${where.sql}`)
    .bind(...where.params)
    .first<{ total: number }>();
  const rows = await db
    .prepare(
      `SELECT ${RES_LIST_COLUMNS} FROM resolutions r ${where.sql}
       ORDER BY (r.year IS NULL), r.year DESC, r.date_decided DESC, r.urn ASC
       LIMIT ? OFFSET ?`,
    )
    .bind(...where.params, query.limit, query.offset)
    .all<Record<string, unknown>>();
  const facets = await resolutionFacets(db);
  return {
    total: Number(totalRow?.total ?? 0),
    limit: query.limit,
    offset: query.offset,
    resolutions: rows.results.map(summaryResolution),
    facets,
  };
}

export async function getResolutionRecord(db: SqlDatabase, id: string): Promise<Record<string, unknown> | null> {
  const candidates = urnAliases(id);
  const placeholders = candidates.map(() => "?").join(",");
  const row = await db
    .prepare(`SELECT r.urn, r.slug, r.body, r.identifier, r.prefix, r.number, r.doi,
      r.agenda_item, r.date_decided, r.year, r.kind, r.status, r.title_eng,
      r.title_fra, r.subject_eng, r.subject_fra, r.action_types, r.meeting_urn,
      r.source_file, r.payload
      FROM resolutions r WHERE r.urn IN (${placeholders}) OR r.slug = ?`)
    .bind(...candidates, id)
    .first<Record<string, unknown>>();
  if (!row) return null;
  const record = parseJson<Record<string, unknown>>(row.payload, {});
  record.urn = row.urn;
  record.slug = row.slug;
  record.body = row.body;
  record.identifier_text = row.identifier;
  record.prefix = row.prefix;
  record.number = row.number;
  record.doi = record.doi ?? row.doi;
  record.agenda_item = record.agenda_item ?? row.agenda_item;
  record.date_decided = record.date_decided ?? row.date_decided;
  record.year = record.year ?? row.year;
  record.kind = record.kind ?? row.kind;
  record.status = record.status ?? row.status;
  record.title_eng = record.title_eng ?? row.title_eng;
  record.title_fra = record.title_fra ?? row.title_fra;
  record.subject_eng = record.subject_eng ?? row.subject_eng;
  record.subject_fra = record.subject_fra ?? row.subject_fra;
  record.action_types = parseJson<string[]>(row.action_types, []);
  record.meeting_urn = record.meeting_urn ?? row.meeting_urn;
  record.source_file = record.source_file ?? row.source_file ?? null;
  if (record.meeting_urn) {
    const meeting = await db
      .prepare("SELECT urn, body, title_eng, title_fra, scheduled_start, scheduled_end, city, country_code FROM meetings WHERE urn = ?")
      .bind(record.meeting_urn)
      .first<Record<string, unknown>>();
    if (meeting) record.meeting = meeting;
  }
  return record;
}

export async function listMeetings(db: SqlDatabase, query: MeetingQuery) {
  const where = meetingWhere(query);
  const totalRow = await db
    .prepare(`SELECT COUNT(*) AS total FROM meetings m ${where.sql}`)
    .bind(...where.params)
    .first<{ total: number }>();
  const rows = await db
    .prepare(
      `SELECT ${MEET_LIST_COLUMNS} FROM meetings m ${where.sql}
       ORDER BY (m.year IS NULL), m.year DESC, m.ordinal DESC, m.urn ASC
       LIMIT ? OFFSET ?`,
    )
    .bind(...where.params, query.limit, query.offset)
    .all<Record<string, unknown>>();
  const facets = await meetingFacets(db);
  return {
    total: Number(totalRow?.total ?? 0),
    limit: query.limit,
    offset: query.offset,
    meetings: rows.results.map(summaryMeeting),
    facets,
  };
}

export async function getMeetingRecord(db: SqlDatabase, id: string): Promise<Record<string, unknown> | null> {
  const candidates = urnAliases(id);
  const placeholders = candidates.map(() => "?").join(",");
  const row = await db
    .prepare(`SELECT payload, urn FROM meetings WHERE urn IN (${placeholders}) OR urn = ? OR substr(urn, length(urn) - length(?) + 1) = ?`)
    .bind(...candidates, id, id, id)
    .first<{ payload: string; urn: string }>();
  if (!row) return null;
  const record = parseJson<Record<string, unknown>>(row.payload, {});
  record.urn = row.urn;
  const linked = await db
    .prepare(`SELECT ${RES_LIST_COLUMNS} FROM resolutions r WHERE r.meeting_urn = ? ORDER BY r.urn ASC`)
    .bind(row.urn)
    .all<Record<string, unknown>>();
  record.linked_resolutions = linked.results.map(summaryResolution);
  return record;
}

export async function editorialReview(db: SqlDatabase) {
  const counts = await db
    .prepare(`SELECT
      (SELECT COUNT(*) FROM resolutions) AS resolutions,
      (SELECT COUNT(*) FROM meetings) AS meetings,
      (SELECT COUNT(*) FROM resolutions WHERE action_types = '[]') AS missing_actions,
      (SELECT COUNT(*) FROM resolutions WHERE title_eng IS NULL AND title_fra IS NULL) AS missing_title,
      (SELECT COUNT(*) FROM resolutions WHERE date_decided IS NULL) AS missing_date,
      (SELECT COUNT(*) FROM resolutions WHERE meeting_urn IS NULL) AS missing_meeting,
      (SELECT COUNT(*) FROM resolutions WHERE status IS NULL) AS unrecorded_status`)
    .first<Record<string, number>>();
  const missing = await db
    .prepare(`SELECT ${RES_LIST_COLUMNS}, r.payload FROM resolutions r
      WHERE r.action_types = '[]' OR (r.title_eng IS NULL AND r.title_fra IS NULL)
         OR r.date_decided IS NULL OR r.meeting_urn IS NULL
      ORDER BY (r.year IS NULL), r.year DESC, r.urn ASC LIMIT 100`)
    .all<Record<string, unknown>>();
  const items = missing.results.map((row) => {
    const payload = parseJson<Record<string, unknown>>(row.payload, {});
    const flags: string[] = [];
    if (row.action_types === "[]") flags.push("missing_actions");
    if (!row.title_eng && !row.title_fra) flags.push("missing_title");
    if (!row.date_decided) flags.push("missing_date");
    if (!row.meeting_urn) flags.push("missing_meeting");
    return { ...summaryResolution(row), flags, provenance: payload.source_file ? { source_file: payload.source_file } : {} };
  });
  return { counts: counts ?? {}, items };
}
