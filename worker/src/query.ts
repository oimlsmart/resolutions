export type SqlValue = string | number | null;

export interface SqlStatement {
  bind(...values: SqlValue[]): SqlStatement;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
}

export interface SqlDatabase {
  prepare(sql: string): SqlStatement;
}

export interface Env {
  DB: SqlDatabase;
  SITE_ORIGIN?: string;
  BROWSER_ORIGIN?: string;
  PAGES_ORIGIN?: string;
}

export interface ResolutionQuery {
  q?: string;
  body?: string;
  year?: number;
  action?: string;
  status?: string;
  meeting?: string;
  limit: number;
  offset: number;
}

export interface MeetingQuery {
  q?: string;
  body?: string;
  year?: number;
  status?: string;
  limit: number;
  offset: number;
}

export class RequestValidationError extends Error {}

export function normalizeText(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenizeQuery(q: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of normalizeText(q).split(" ")) {
    if (token && !seen.has(token)) { seen.add(token); out.push(token); }
  }
  return out;
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function parseIntParam(params: URLSearchParams, name: string, fallback: number, min: number, max: number): number {
  const raw = params.get(name);
  if (raw === null || raw.trim() === "") return fallback;
  if (!/^\d+$/.test(raw.trim())) throw new RequestValidationError(`Invalid "${name}" (expected integer ${min}-${max})`);
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RequestValidationError(`Invalid "${name}" (expected integer ${min}-${max})`);
  }
  return value;
}

function nonEmpty(params: URLSearchParams, name: string): string | undefined {
  const raw = params.get(name);
  if (raw === null) return undefined;
  const trimmed = raw.trim();
  return trimmed === "" ? undefined : trimmed;
}

export function parseBody(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const v = value.toLowerCase();
  if (!["ciml", "conference", "dc"].includes(v)) {
    throw new RequestValidationError(`Invalid "body" value "${value}" (expected ciml, conference or dc)`);
  }
  return v;
}

export function parseResolutionQuery(params: URLSearchParams): ResolutionQuery {
  const q = nonEmpty(params, "q");
  const body = parseBody(nonEmpty(params, "body")?.toLowerCase());
  const yearRaw = nonEmpty(params, "year");
  let year: number | undefined;
  if (yearRaw !== undefined) {
    if (!/^\d{4}$/.test(yearRaw)) throw new RequestValidationError(`Invalid "year" value "${yearRaw}"`);
    year = Number(yearRaw);
  }
  return {
    q,
    body,
    year,
    action: nonEmpty(params, "action")?.toLowerCase(),
    status: nonEmpty(params, "status"),
    meeting: nonEmpty(params, "meeting"),
    limit: parseIntParam(params, "limit", 25, 1, 200),
    offset: parseIntParam(params, "offset", 0, 0, 1000000),
  };
}

export function parseMeetingQuery(params: URLSearchParams): MeetingQuery {
  const q = nonEmpty(params, "q");
  const body = parseBody(nonEmpty(params, "body")?.toLowerCase());
  const yearRaw = nonEmpty(params, "year");
  let year: number | undefined;
  if (yearRaw !== undefined) {
    if (!/^\d{4}$/.test(yearRaw)) throw new RequestValidationError(`Invalid "year" value "${yearRaw}"`);
    year = Number(yearRaw);
  }
  return {
    q,
    body,
    year,
    status: nonEmpty(params, "status"),
    limit: parseIntParam(params, "limit", 25, 1, 200),
    offset: parseIntParam(params, "offset", 0, 0, 1000000),
  };
}

export function urnAliases(raw: string): string[] {
  const s = raw.trim();
  const out = [s];
  if (s.startsWith("urn:oiml:ciml:resolution:")) out.push("urn:oiml:doc:ciml:resolution:" + s.slice("urn:oiml:ciml:resolution:".length));
  if (s.startsWith("urn:oiml:conference:resolution:")) out.push("urn:oiml:doc:conf:resolution:" + s.slice("urn:oiml:conference:resolution:".length));
  return [...new Set(out)];
}
