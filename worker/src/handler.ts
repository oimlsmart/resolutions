import {
  parseMeetingQuery,
  parseResolutionQuery,
  RequestValidationError,
  type Env,
  type SqlDatabase,
} from "./query.ts";
import {
  editorialReview,
  getMeetingRecord,
  getResolutionRecord,
  listMeetings,
  listResolutions,
} from "./repo.ts";
import { processMcpPayload } from "./mcp.ts";
import {
  FORMAT_CONTENT_TYPE,
  meetingJsonLd,
  meetingTurtle,
  negotiateFormat,
  resolutionJsonLd,
  resolutionTurtle,
} from "./serialize.ts";
import openapi from "../openapi.json" with { type: "json" };
import mcpServerCard from "../mcp-server-card.json" with { type: "json" };

export const SERVICE_NAME = "oiml-resolutions-worker";
export const SERVICE_VERSION = "0.1.0";
export const API_SCHEMA = "oiml-resolutions-api/2";
export const ERROR_SCHEMA = "oiml-resolutions-error-api/1";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
};

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(`${JSON.stringify(body, null, 2)}\n`, {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS, ...headers },
  });
}

function errorResponse(status: number, code: string, message: string, headers: Record<string, string> = {}): Response {
  return json({ schema: ERROR_SCHEMA, error: { code, message } }, status, { "Cache-Control": "no-store", ...headers });
}

function methodNotAllowed(allow: string): Response {
  return errorResponse(405, "method_not_allowed", `Method not allowed (allowed: ${allow})`, { Allow: allow });
}

function stripResolutionsPrefix(pathname: string): string {
  if (pathname === "/resolutions") return "/";
  if (pathname.startsWith("/resolutions/")) return pathname.slice("/resolutions".length);
  return pathname;
}

function browserBase(env: Env): string {
  return (env.BROWSER_ORIGIN ?? env.SITE_ORIGIN ?? "https://www.oimlsmart.org/resolutions").replace(/\/+$/, "");
}

function resolutionBrowserUrl(env: Env, urn: string): string {
  return `${browserBase(env)}/en/decisions/${encodeURIComponent(urn)}`;
}

function meetingBrowserUrl(env: Env, urn: string): string {
  return `${browserBase(env)}/en/meetings/${encodeURIComponent(urn)}`;
}

function withResolutionLinks(record: Record<string, unknown>, env: Env): Record<string, unknown> {
  const urn = String(record.urn ?? "");
  return {
    ...record,
    browser_url: resolutionBrowserUrl(env, urn),
    meeting_browser_url: record.meeting_urn ? meetingBrowserUrl(env, String(record.meeting_urn)) : null,
    bulletin_search_url: `https://bulletin.oimlsmart.org/search?q=${encodeURIComponent(String(record.identifier ?? urn))}`,
    provenance: {
      source_file: record.source_file ?? null,
      meeting_urn: record.meeting_urn ?? null,
    },
  };
}

function withMeetingLinks(record: Record<string, unknown>, env: Env): Record<string, unknown> {
  const urn = String(record.urn ?? "");
  return {
    ...record,
    browser_url: meetingBrowserUrl(env, urn),
    provenance: { source_file: record.source_file ?? null },
  };
}

async function serveResolution(
  request: Request,
  url: URL,
  id: string,
  env: Env,
  browserRedirect: boolean,
): Promise<Response> {
  const record = await getResolutionRecord(env.DB, id);
  if (!record) return errorResponse(404, "not_found", `No resolution matching "${id}"`);
  const merged = withResolutionLinks(record, env);
  const formatParam = url.searchParams.get("format");
  const accept = request.headers.get("accept") ?? "";
  const dataRequested = formatParam !== null || /application\/(?:ld\+)?json|text\/turtle|application\/turtle/i.test(accept);
  if (browserRedirect && !dataRequested) {
    return Response.redirect(resolutionBrowserUrl(env, String(merged.urn)), 301);
  }
  let format: "json" | "jsonld" | "turtle";
  try { format = negotiateFormat(accept, formatParam); } catch (e) {
    return errorResponse(400, "bad_request", e instanceof Error ? e.message : String(e));
  }
  const headers: Record<string, string> = { Vary: "Accept", "Cache-Control": "public, max-age=300" };
  const doc = resolutionJsonLd(merged, String(merged.browser_url));
  if (format === "jsonld") return new Response(`${JSON.stringify(doc, null, 2)}\n`, { status: 200, headers: { ...headers, ...CORS_HEADERS, "Content-Type": FORMAT_CONTENT_TYPE.jsonld } });
  if (format === "turtle") return new Response(resolutionTurtle(merged, String(merged.browser_url)), { status: 200, headers: { ...headers, ...CORS_HEADERS, "Content-Type": FORMAT_CONTENT_TYPE.turtle } });
  return json({ schema: API_SCHEMA, resolution: merged }, 200, headers);
}

async function serveMeeting(
  request: Request,
  url: URL,
  id: string,
  env: Env,
  browserRedirect: boolean,
): Promise<Response> {
  const record = await getMeetingRecord(env.DB, id);
  if (!record) return errorResponse(404, "not_found", `No meeting matching "${id}"`);
  const merged = withMeetingLinks(record, env);
  const formatParam = url.searchParams.get("format");
  const accept = request.headers.get("accept") ?? "";
  const dataRequested = formatParam !== null || /application\/(?:ld\+)?json|text\/turtle|application\/turtle/i.test(accept);
  if (browserRedirect && !dataRequested) {
    return Response.redirect(meetingBrowserUrl(env, String(merged.urn)), 301);
  }
  let format: "json" | "jsonld" | "turtle";
  try { format = negotiateFormat(accept, formatParam); } catch (e) {
    return errorResponse(400, "bad_request", e instanceof Error ? e.message : String(e));
  }
  const headers: Record<string, string> = { Vary: "Accept", "Cache-Control": "public, max-age=300" };
  const doc = meetingJsonLd(merged, String(merged.browser_url));
  if (format === "jsonld") return new Response(`${JSON.stringify(doc, null, 2)}\n`, { status: 200, headers: { ...headers, ...CORS_HEADERS, "Content-Type": FORMAT_CONTENT_TYPE.jsonld } });
  if (format === "turtle") return new Response(meetingTurtle(merged, String(merged.browser_url)), { status: 200, headers: { ...headers, ...CORS_HEADERS, "Content-Type": FORMAT_CONTENT_TYPE.turtle } });
  return json({ schema: API_SCHEMA, meeting: merged }, 200, headers);
}

function extractUrn(path: string): string | null {
  if (path.startsWith("/urn:")) {
    try { return decodeURIComponent(path.slice(1)); } catch { return null; }
  }
  if (path.startsWith("/urn/")) {
    try { return decodeURIComponent(path.slice("/urn/".length)).replace(/\/+$/, ""); } catch { return null; }
  }
  return null;
}

async function handleMcp(request: Request, db: SqlDatabase): Promise<Response> {
  let payload: unknown;
  try {
    payload = JSON.parse(await request.text());
  } catch {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400, { "Cache-Control": "no-store" });
  }
  const result = await processMcpPayload(payload, db);
  if (result.body === undefined) return new Response(null, { status: result.status, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } });
  return json(result.body, result.status, { "Cache-Control": "no-store" });
}

export async function handleFetch(request: Request, env: Env): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (method === "HEAD") {
    const getReq = new Request(request.url, { method: "GET", headers: request.headers });
    const res = await handleFetch(getReq, env);
    return new Response(null, { status: res.status, headers: res.headers });
  }

  const url = new URL(request.url);
  const rawPath = stripResolutionsPrefix(url.pathname).replace(/\/+$/, "") || "/";
  let path = rawPath;
  try { path = decodeURIComponent(rawPath); } catch { return errorResponse(400, "invalid_request", "Malformed URL encoding"); }

  try {
    if (path === "/healthz") {
      if (method !== "GET") return methodNotAllowed("GET");
      const row = await env.DB
        .prepare("SELECT (SELECT COUNT(*) FROM resolutions) AS resolutions, (SELECT COUNT(*) FROM meetings) AS meetings")
        .first<{ resolutions: number; meetings: number }>();
      return json({
        schema: "oiml-resolutions-health-api/1",
        status: "ok",
        db: "ok",
        service: SERVICE_NAME,
        version: SERVICE_VERSION,
        resolutions: Number(row?.resolutions ?? 0),
        meetings: Number(row?.meetings ?? 0),
      }, 200, { "Cache-Control": "no-store" });
    }

    if (path === "/openapi.json") {
      if (method !== "GET") return methodNotAllowed("GET");
      return json(openapi, 200, { "Cache-Control": "public, max-age=300" });
    }
    if (path === "/.well-known/mcp") {
      if (method !== "GET") return methodNotAllowed("GET");
      return json(mcpServerCard, 200, { "Cache-Control": "public, max-age=300" });
    }
    if (path === "/llms.txt") {
      if (method !== "GET") return methodNotAllowed("GET");
      const text = [
        "# OIML Resolutions API",
        `# ${browserBase(env)}`,
        "GET /v1/resolutions?q=&body=&year=&action=&status=&meeting=&limit=&offset=",
        "GET /v1/resolutions/{urn-or-slug}",
        "GET /v1/meetings?q=&body=&year=&status=&limit=&offset=",
        "GET /v1/meetings/{urn}",
        "GET /v1/editorial/review",
        "POST /mcp (search_resolutions, get_resolution, get_meeting)",
        "GET /urn/<urn> — content negotiation (JSON/JSON-LD/Turtle) or 301 to the browser page",
        "",
      ].join("\n");
      return new Response(text, { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8", ...CORS_HEADERS } });
    }

    if (path === "/mcp") {
      if (method !== "POST") return methodNotAllowed("POST");
      return handleMcp(request, env.DB);
    }

    if (path === "/v1/resolutions") {
      if (method !== "GET") return methodNotAllowed("GET");
      const query = parseResolutionQuery(url.searchParams);
      const data = await listResolutions(env.DB, query);
      return json({ schema: API_SCHEMA, ...data }, 200, { Vary: "Accept", "Cache-Control": "public, max-age=300" });
    }
    if (path.startsWith("/v1/resolutions/")) {
      if (method !== "GET") return methodNotAllowed("GET");
      const id = path.slice("/v1/resolutions/".length);
      if (!id || id.includes("/")) return errorResponse(404, "not_found", `No resolution matching "${id}"`);
      return serveResolution(request, url, id, env, false);
    }

    if (path === "/v1/meetings") {
      if (method !== "GET") return methodNotAllowed("GET");
      const query = parseMeetingQuery(url.searchParams);
      const data = await listMeetings(env.DB, query);
      return json({ schema: API_SCHEMA, ...data }, 200, { Vary: "Accept", "Cache-Control": "public, max-age=300" });
    }
    if (path.startsWith("/v1/meetings/")) {
      if (method !== "GET") return methodNotAllowed("GET");
      const id = path.slice("/v1/meetings/".length);
      if (!id || id.includes("/")) return errorResponse(404, "not_found", `No meeting matching "${id}"`);
      return serveMeeting(request, url, id, env, false);
    }

    if (path === "/v1/editorial/review") {
      if (method !== "GET") return methodNotAllowed("GET");
      const data = await editorialReview(env.DB);
      return json({ schema: "oiml-resolutions-editorial-api/1", ...data }, 200, { "Cache-Control": "public, max-age=300" });
    }

    const urn = extractUrn(path);
    if (urn) {
      if (method !== "GET") return methodNotAllowed("GET");
      const resolution = await getResolutionRecord(env.DB, urn);
      if (resolution) return serveResolution(request, url, urn, env, true);
      const meeting = await getMeetingRecord(env.DB, urn);
      if (meeting) return serveMeeting(request, url, urn, env, true);
      return errorResponse(404, "not_found", `No resolution or meeting matching URN "${urn}"`);
    }

    if ((method === "GET" || method === "HEAD") && env.PAGES_ORIGIN) {
      const first = path.split("/").filter(Boolean)[0] ?? "";
      const apiFirst = ["v1", "mcp", "healthz", "openapi.json", ".well-known", "llms.txt"];
      if (!apiFirst.includes(first) && !first.startsWith("urn")) {
        const upstreamUrl = new URL(`${path}${url.search}`, env.PAGES_ORIGIN);
        const headers = new Headers();
        const accept = request.headers.get("accept");
        if (accept) headers.set("accept", accept);
        const upstream = await fetch(upstreamUrl.toString(), { method: method === "HEAD" ? "HEAD" : "GET", headers, redirect: "manual" });
        const outHeaders = new Headers(upstream.headers);
        outHeaders.delete("content-encoding");
        outHeaders.delete("content-length");
        return new Response(method === "HEAD" ? null : upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: outHeaders });
      }
    }
    return errorResponse(404, "not_found", `No route for ${method} ${path}`);
  } catch (e) {
    if (e instanceof RequestValidationError) return errorResponse(400, "invalid_request", e.message);
    console.error("resolutions-worker: unhandled error", e);
    return errorResponse(500, "internal", "Internal error");
  }
}
