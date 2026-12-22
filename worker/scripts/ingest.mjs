#!/usr/bin/env node
/**
 * Build the D1 ingest snapshot for the resolutions/meetings Worker.
 *
 * Input:  resolutions/*.yaml (Edoxen decision collections) and
 *         edoxen-data/meetings/*.yaml.
 * Output: worker/dist/resolutions.json (normalized rows)
 *         worker/dist/resolutions.sql  (DELETE + INSERT snapshot)
 *
 * Pure file transform; deterministic output (documents sorted by URN).
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKER_ROOT = resolve(HERE, "..");
const REPO_ROOT = resolve(WORKER_ROOT, "..");
const DEFAULT_OUT_DIR = join(WORKER_ROOT, "dist");

export const INGEST_SCHEMA = "oiml-resolutions-ingest/1";

export function loadYamlParser() {
  const require = createRequire(join(REPO_ROOT, "browser", "package.json"));
  const { parse } = require("yaml");
  if (typeof parse !== "function") throw new Error("yaml.parse unavailable");
  return parse;
}

export function normalizeText(value) {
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

export function bodyOfUrn(urn, fallback = "ciml") {
  const s = String(urn ?? "");
  if (s.startsWith("urn:oiml:doc:conf:") || s.startsWith("urn:oiml:conference:")) return "conference";
  if (s.startsWith("urn:oiml:doc:ciml:") || s.startsWith("urn:oiml:ciml:")) return "ciml";
  if (s.startsWith("urn:oiml:dc:") || s.startsWith("urn:oiml:doc:dc:")) return "dc";
  return fallback;
}

export function slugOfUrn(urn) {
  return String(urn)
    .replace(/^urn:oiml:(doc:)?/i, "")
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

function localized(entries, spelling, fallback = "") {
  if (!Array.isArray(entries)) return fallback;
  const hit = entries.find((e) => e && e.spelling === spelling && typeof e.value === "string");
  if (hit) return hit.value;
  const any = entries.find((e) => e && typeof e.value === "string");
  return any ? any.value : fallback;
}

function collectTextValues(value, out = []) {
  if (value === null || value === undefined) return out;
  if (typeof value === "string") { out.push(value); return out; }
  if (Array.isArray(value)) { for (const item of value) collectTextValues(item, out); return out; }
  if (typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (k === "spelling" || k === "type" || k === "prefix" || k === "kind") continue;
      collectTextValues(v, out);
    }
  }
  return out;
}

export function normalizeResolution(decision, metadata, sourceFile) {
  const urn = typeof decision?.urn === "string" ? decision.urn : "";
  if (!urn) throw new Error(`resolution in ${sourceFile} lacks urn`);
  const identifier = Array.isArray(decision.identifier) && decision.identifier.length > 0
    ? decision.identifier[0]
    : {};
  const dates = Array.isArray(decision.dates) ? decision.dates : [];
  const dateDecided = (dates.find((d) => d?.type === "decided") ?? dates[0])?.date ?? null;
  const year = dateDecided ? Number(String(dateDecided).slice(0, 4)) : null;
  const actionTypes = [...new Set((decision.actions ?? []).map((a) => a?.type).filter(Boolean))].sort();
  const titleEng = localized(decision.title, "eng");
  const titleFra = localized(decision.title, "fra");
  const subjectEng = localized(decision.subject, "eng");
  const subjectFra = localized(decision.subject, "fra");
  const body = bodyOfUrn(urn, sourceFile.includes("conference") ? "conference" : "ciml");
  const identifierText = identifier.prefix && identifier.number
    ? `${identifier.prefix} ${identifier.number}`
    : String(identifier.number ?? slugOfUrn(urn));
  const searchText = normalizeText([
    urn,
    decision.doi,
    identifierText,
    decision.agenda_item,
    titleEng,
    titleFra,
    subjectEng,
    subjectFra,
    ...collectTextValues(decision.actions),
    ...collectTextValues(decision.considerations),
  ].filter(Boolean).join(" "));
  const payload = {
    ...decision,
    meeting_urn: decision.meeting_urn ?? metadata?.meeting_urn ?? null,
    source_file: sourceFile,
  };
  return {
    urn,
    slug: slugOfUrn(urn),
    body,
    identifier: identifierText,
    prefix: identifier.prefix ?? null,
    number: identifier.number != null ? String(identifier.number) : null,
    doi: decision.doi ?? null,
    agenda_item: decision.agenda_item != null ? String(decision.agenda_item) : null,
    date_decided: dateDecided,
    year: Number.isFinite(year) ? year : null,
    kind: decision.kind ?? "resolution",
    status: decision.status ?? null,
    title_eng: titleEng || null,
    title_fra: titleFra || null,
    subject_eng: subjectEng || null,
    subject_fra: subjectFra || null,
    action_types: actionTypes,
    meeting_urn: decision.meeting_urn ?? metadata?.meeting_urn ?? null,
    source_file: sourceFile,
    payload,
    search_text: searchText,
  };
}

export function normalizeMeeting(doc, sourceFile) {
  const urn = typeof doc?.urn === "string" ? doc.urn : "";
  if (!urn) throw new Error(`meeting in ${sourceFile} lacks urn`);
  const committee = doc.committee ?? {};
  const dateRange = doc.scheduled_date_range ?? {};
  const start = dateRange.start ?? null;
  const end = dateRange.end ?? null;
  const year = start ? Number(String(start).slice(0, 4)) : null;
  const titleEng = localized(doc.title, "eng") || localized(committee.name, "eng");
  const titleFra = localized(doc.title, "fra") || localized(committee.name, "fra");
  const agenda = doc.agenda ?? { status: null, items: [] };
  const searchText = normalizeText([
    urn,
    titleEng,
    titleFra,
    committee.code,
    committee.name,
    doc.city,
    doc.country_code,
    ...collectTextValues(agenda),
    ...collectTextValues(doc.decisions),
  ].filter(Boolean).join(" "));
  const payload = { ...doc, source_file: sourceFile };
  return {
    urn,
    body: bodyOfUrn(urn, urn.includes("conference") ? "conference" : "ciml"),
    ordinal: Number.isInteger(doc.ordinal) ? doc.ordinal : null,
    type: doc.type ?? null,
    status: doc.status ?? null,
    committee_code: committee.code ?? null,
    title_eng: titleEng || null,
    title_fra: titleFra || null,
    scheduled_start: start,
    scheduled_end: end,
    year: Number.isFinite(year) ? year : null,
    city: doc.city ?? null,
    country_code: doc.country_code ?? null,
    agenda_json: agenda,
    decisions_json: doc.decisions ?? [],
    minutes_json: doc.minutes ?? [],
    payload,
    search_text: searchText,
  };
}

export function parseCorpus({ resolutionsDir, meetingsDir, parse = loadYamlParser() }) {
  const byUrn = new Map();
  const resFiles = readdirSync(resolutionsDir).filter((f) => f.endsWith(".yaml") && !f.startsWith("_")).sort();
  for (const file of resFiles) {
    const doc = parse(readFileSync(join(resolutionsDir, file), "utf8"));
    if (!doc || typeof doc !== "object") continue;
    for (const decision of doc.decisions ?? []) {
      const record = normalizeResolution(decision, doc.metadata ?? {}, file);
      const existing = byUrn.get(record.urn);
      if (!existing) {
        byUrn.set(record.urn, { ...record, duplicate_count: 0 });
      } else {
        const existingSize = JSON.stringify(existing.payload).length;
        const candidateSize = JSON.stringify(record.payload).length;
        const duplicateCount = (existing.duplicate_count ?? 0) + 1;
        if (candidateSize > existingSize) byUrn.set(record.urn, { ...record, duplicate_count: duplicateCount });
        else existing.duplicate_count = duplicateCount;
      }
    }
  }
  const resolutions = [...byUrn.values()];
  const meetings = [];
  if (existsSync(meetingsDir)) {
    const meetFiles = readdirSync(meetingsDir).filter((f) => /\.ya?ml$/.test(f) && !f.startsWith("_")).sort();
    for (const file of meetFiles) {
      const doc = parse(readFileSync(join(meetingsDir, file), "utf8"));
      if (!doc || typeof doc !== "object" || !doc.urn) continue;
      meetings.push(normalizeMeeting(doc, file));
    }
  }
  for (const record of resolutions) {
    if (record.duplicate_count > 0) {
      record.payload = { ...record.payload, duplicate_count: record.duplicate_count };
    }
  }
  resolutions.sort((a, b) => a.urn.localeCompare(b.urn));
  meetings.sort((a, b) => a.urn.localeCompare(b.urn));
  return { resolutions, meetings };
}

function sqlValue(value) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "NULL";
  if (typeof value === "boolean") return value ? "1" : "0";
  return `'${String(value).replace(/'/g, "''")}'`;
}

export function buildSql(dataset) {
  const out = ["-- OIML resolutions/meetings D1 seed generated by worker/scripts/ingest.mjs"];
  out.push("DELETE FROM resolutions;", "DELETE FROM meetings;");
  for (const m of dataset.meetings) {
    out.push(`INSERT INTO meetings (urn, body, ordinal, type, status, committee_code, title_eng, title_fra, scheduled_start, scheduled_end, year, city, country_code, agenda_json, decisions_json, minutes_json, payload, search_text) VALUES (${[
      m.urn, m.body, m.ordinal, m.type, m.status, m.committee_code, m.title_eng, m.title_fra,
      m.scheduled_start, m.scheduled_end, m.year, m.city, m.country_code,
      JSON.stringify(m.agenda_json), JSON.stringify(m.decisions_json), JSON.stringify(m.minutes_json),
      JSON.stringify(m.payload), m.search_text,
    ].map(sqlValue).join(",")});`);
  }
  for (const r of dataset.resolutions) {
    out.push(`INSERT INTO resolutions (urn, slug, body, identifier, prefix, number, doi, agenda_item, date_decided, year, kind, status, title_eng, title_fra, subject_eng, subject_fra, action_types, meeting_urn, source_file, payload, search_text) VALUES (${[
      r.urn, r.slug, r.body, r.identifier, r.prefix, r.number, r.doi, r.agenda_item, r.date_decided,
      r.year, r.kind, r.status, r.title_eng, r.title_fra, r.subject_eng, r.subject_fra,
      JSON.stringify(r.action_types), r.meeting_urn, r.source_file, JSON.stringify(r.payload), r.search_text,
    ].map(sqlValue).join(",")});`);
  }
  return out.join("\n") + "\n";
}

export function ingest({ resolutionsDir = join(REPO_ROOT, "resolutions"), meetingsDir = join(REPO_ROOT, "edoxen-data", "meetings"), outDir = DEFAULT_OUT_DIR } = {}) {
  const dataset = parseCorpus({ resolutionsDir, meetingsDir });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "resolutions.json"), JSON.stringify(dataset, null, 2) + "\n");
  writeFileSync(join(outDir, "resolutions.sql"), buildSql(dataset));
  return dataset;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dataset = ingest();
  console.log(`ingest: ${dataset.resolutions.length} resolutions, ${dataset.meetings.length} meetings -> worker/dist/resolutions.{json,sql}`);
}
