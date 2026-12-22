import { getMeetingRecord, getResolutionRecord, listMeetings, listResolutions } from "./repo.ts";
import { parseMeetingQuery, parseResolutionQuery, RequestValidationError, type SqlDatabase } from "./query.ts";

export const MCP_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
export const MCP_TOOLS = [
  {
    name: "search_resolutions",
    description: "Search OIML CIML/Conference resolutions by keyword, body, year, action type, status or meeting URN.",
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string" },
        body: { type: "string", enum: ["ciml", "conference", "dc"] },
        year: { type: "integer" },
        action: { type: "string" },
        status: { type: "string" },
        meeting: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 200 },
        offset: { type: "integer", minimum: 0 },
      },
    },
  },
  {
    name: "get_resolution",
    description: "Fetch one resolution by URN or slug, including title, subject, actions, considerations and meeting link.",
    inputSchema: { type: "object", properties: { urn: { type: "string" } }, required: ["urn"] },
  },
  {
    name: "get_meeting",
    description: "Fetch one meeting by URN with agenda, minutes, decisions and linked resolutions.",
    inputSchema: { type: "object", properties: { urn: { type: "string" } }, required: ["urn"] },
  },
];

function result(id: unknown, value: unknown) {
  return { jsonrpc: "2.0", id, result: value };
}

function error(id: unknown, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function asParams(args: Record<string, unknown>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(args)) {
    if (v === undefined || v === null) continue;
    if (Array.isArray(v)) {
      for (const item of v) params.append(k, String(item));
    } else {
      params.set(k, String(v));
    }
  }
  return params;
}

async function callTool(name: string, args: Record<string, unknown>, db: SqlDatabase) {
  if (name === "search_resolutions") {
    const query = parseResolutionQuery(asParams(args));
    const data = await listResolutions(db, query);
    return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data };
  }
  if (name === "get_resolution") {
    const urn = typeof args.urn === "string" ? args.urn.trim() : "";
    if (!urn) throw new RequestValidationError('Missing required argument "urn" (string)');
    const record = await getResolutionRecord(db, urn);
    if (!record) return { content: [{ type: "text", text: `No resolution with URN "${urn}"` }], isError: true };
    return { content: [{ type: "text", text: JSON.stringify(record) }], structuredContent: record };
  }
  if (name === "get_meeting") {
    const urn = typeof args.urn === "string" ? args.urn.trim() : "";
    if (!urn) throw new RequestValidationError('Missing required argument "urn" (string)');
    const record = await getMeetingRecord(db, urn);
    if (!record) return { content: [{ type: "text", text: `No meeting with URN "${urn}"` }], isError: true };
    return { content: [{ type: "text", text: JSON.stringify(record) }], structuredContent: record };
  }
  throw new RequestValidationError(`Unknown tool: ${name}`);
}

async function handleOne(message: unknown, db: SqlDatabase): Promise<Record<string, unknown> | null> {
  if (!message || typeof message !== "object" || Array.isArray(message)) {
    return error(null, -32600, "Invalid Request");
  }
  const msg = message as Record<string, unknown>;
  const id = msg.id ?? null;
  const method = typeof msg.method === "string" ? msg.method : "";
  if (method === "notifications/initialized" || method === "notifications/cancelled") return null;
  if (method === "initialize") {
    const requested = typeof (msg.params as Record<string, unknown> | undefined)?.protocolVersion === "string"
      ? (msg.params as Record<string, unknown>).protocolVersion as string
      : undefined;
    const protocolVersion = requested && MCP_PROTOCOL_VERSIONS.includes(requested) ? requested : MCP_PROTOCOL_VERSIONS[0];
    return result(id, {
      protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: "oiml-resolutions-mcp", version: "0.1.0" },
      instructions: "Search and fetch OIML resolutions and meetings with URNs.",
    });
  }
  if (method === "ping") return result(id, {});
  if (method === "tools/list") return result(id, { tools: MCP_TOOLS });
  if (method === "tools/call") {
    const params = (msg.params && typeof msg.params === "object" ? msg.params : {}) as Record<string, unknown>;
    const name = typeof params.name === "string" ? params.name : "";
    const args = (params.arguments && typeof params.arguments === "object" ? params.arguments : {}) as Record<string, unknown>;
    try {
      return result(id, await callTool(name, args, db));
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return error(id, e instanceof RequestValidationError ? -32602 : -32603, message);
    }
  }
  return error(id, -32601, `Method not found: ${method}`);
}

export async function processMcpPayload(payload: unknown, db: SqlDatabase): Promise<{ status: number; body: unknown }> {
  if (Array.isArray(payload)) {
    if (payload.length === 0) return { status: 400, body: error(null, -32600, "Invalid Request") };
    const out = [];
    for (const item of payload) {
      const res = await handleOne(item, db);
      if (res !== null) out.push(res);
    }
    return out.length ? { status: 200, body: out } : { status: 202, body: undefined };
  }
  const res = await handleOne(payload, db);
  return res === null ? { status: 202, body: undefined } : { status: 200, body: res };
}
