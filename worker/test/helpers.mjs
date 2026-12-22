import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { normalizeResolution, normalizeMeeting, buildSql } from "../scripts/ingest.mjs";
import worker from "../src/index.ts";

const WORKER_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCHEMA_SQL = readFileSync(join(WORKER_ROOT, "schema.sql"), "utf8");

export const FIXTURE_RESOLUTIONS = [
  normalizeResolution({
    identifier: [{ prefix: "CIML", number: "2023/05" }],
    doi: "10.63493/resolutions/ciml202305",
    urn: "urn:oiml:doc:ciml:resolution:2023-05",
    agenda_item: "6",
    dates: [{ date: "2023-10-16", type: "decided" }],
    title: [{ spelling: "eng", value: "Appointment of CIML Second Vice-President" }, { spelling: "fra", value: "Nomination du deuxième vice-président du CIML" }],
    subject: [{ spelling: "eng", value: "CIML" }],
    actions: [{ type: "elects", message: [{ spelling: "eng", value: "Selects Mr Bill Loizides as its Second Vice-President." }] }],
  }, { meeting_urn: "urn:oiml:ciml:meeting:ciml-58" }, "ciml-58-resolutions.yaml"),
  normalizeResolution({
    identifier: [{ prefix: "CIML", number: "2022/02" }],
    doi: "10.63493/resolutions/ciml202202",
    urn: "urn:oiml:doc:ciml:resolution:2022-02",
    agenda_item: "2",
    dates: [{ date: "2022-10-06", type: "decided" }],
    title: [{ spelling: "eng", value: "Financial report" }],
    actions: [{ type: "approves", message: [{ spelling: "eng", value: "Approves the financial report." }] }],
  }, { meeting_urn: "urn:oiml:ciml:meeting:ciml-57" }, "ciml-57-resolutions.yaml"),
  normalizeResolution({
    identifier: [{ prefix: "Conference", number: "15.01" }],
    doi: "10.63493/resolutions/conf1501",
    urn: "urn:oiml:doc:conf:resolution:15.01",
    agenda_item: null,
    dates: [{ date: "2012-10-11", type: "decided" }],
    title: [{ spelling: "fra", value: "Résolution de la Conférence" }],
    actions: [{ type: "notes", message: [{ spelling: "fra", value: "Note la résolution." }] }],
  }, { meeting_urn: "urn:oiml:conference:meeting:conference-15" }, "conference-15-resolutions.yaml"),
];

export const FIXTURE_MEETINGS = [
  normalizeMeeting({
    identifier: [{ prefix: "CIML", number: "58" }],
    urn: "urn:oiml:ciml:meeting:ciml-58",
    ordinal: 58,
    type: "plenary",
    status: "completed",
    committee: { code: "CIML", name: [{ spelling: "eng", value: "International Committee of Legal Metrology (CIML)" }] },
    title: [{ spelling: "eng", value: "58th CIML Meeting" }],
    scheduled_date_range: { start: "2023-10-16", end: "2023-10-17" },
    city: "THBKK",
    country_code: "TH",
    agenda: { status: "final", items: [{ label: "6", kind: "numbered", title: [{ spelling: "eng", value: "Elections" }], outcome: "adopted" }] },
    decisions: [],
    minutes: [{ urn: "urn:oiml:ciml:minutes:ciml-58-eng", spelling: "eng" }],
  }, "ciml-58.yaml"),
  normalizeMeeting({
    identifier: [{ prefix: "Conference", number: "15" }],
    urn: "urn:oiml:conference:meeting:conference-15",
    ordinal: 15,
    type: "plenary",
    status: "completed",
    committee: { code: "Conference", name: [{ spelling: "eng", value: "OIML Conference" }] },
    title: [{ spelling: "eng", value: "15th OIML Conference" }],
    scheduled_date_range: { start: "2012-10-10", end: "2012-10-12" },
    agenda: { status: "final", items: [] },
    decisions: [],
    minutes: [],
  }, "conference-15.yaml"),
];

export function createFixtureDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(SCHEMA_SQL);
  db.exec(buildSql({ resolutions: FIXTURE_RESOLUTIONS, meetings: FIXTURE_MEETINGS }));
  return db;
}

export function sqliteD1(db) {
  return {
    prepare(sql) {
      let bound = [];
      const statement = {
        bind(...values) { bound = values; return statement; },
        async all() {
          const prepared = db.prepare(sql);
          const results = bound.length > 0 ? prepared.all(...bound) : prepared.all();
          return { results, success: true, meta: {} };
        },
        async first(column) {
          const prepared = db.prepare(sql);
          const row = bound.length > 0 ? prepared.get(...bound) : prepared.get();
          if (row === undefined || row === null) return null;
          if (column !== undefined) return row[column] ?? null;
          return row;
        },
      };
      return statement;
    },
  };
}

export function createEnv(db = createFixtureDb()) {
  return { DB: sqliteD1(db) };
}

export async function fetchWorker(env, path, init) {
  const request = new Request(`http://localhost:8787${path}`, init);
  return worker.fetch(request, env);
}

export async function fetchJson(env, path, init) {
  const res = await fetchWorker(env, path, init);
  const body = await res.json();
  return { response: res, body };
}
