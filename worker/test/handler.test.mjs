import test from "node:test";
import assert from "node:assert/strict";
import { createEnv, fetchJson, fetchWorker } from "./helpers.mjs";

const env = createEnv();

test("healthz reports counts", async () => {
  const { response, body } = await fetchJson(env, "/healthz");
  assert.equal(response.status, 200);
  assert.equal(body.status, "ok");
  assert.equal(body.resolutions, 3);
  assert.equal(body.meetings, 2);
});

test("list resolutions supports q, filters, facets and pagination", async () => {
  const all = await fetchJson(env, "/v1/resolutions");
  assert.equal(all.response.status, 200);
  assert.equal(all.body.schema, "oiml-resolutions-api/2");
  assert.equal(all.body.total, 3);
  assert.equal(all.body.resolutions.length, 3);
  assert.ok(all.body.facets.body.ciml >= 2);
  assert.ok(all.body.facets.action.elects);

  const search = await fetchJson(env, "/v1/resolutions?q=vice-president");
  assert.equal(search.body.total, 1);
  assert.equal(search.body.resolutions[0].urn, "urn:oiml:doc:ciml:resolution:2023-05");

  const filtered = await fetchJson(env, "/v1/resolutions?body=conference&year=2012&action=notes");
  assert.equal(filtered.body.total, 1);
  assert.equal(filtered.body.resolutions[0].identifier, "Conference 15.01");

  const paged = await fetchJson(env, "/v1/resolutions?limit=1&offset=1");
  assert.equal(paged.body.resolutions.length, 1);

  const bad = await fetchJson(env, "/v1/resolutions?body=nope");
  assert.equal(bad.response.status, 400);
});

test("resolution detail resolves urn, slug and proposed aliases; JSON-LD/Turtle", async () => {
  const detail = await fetchJson(env, "/v1/resolutions/urn:oiml:doc:ciml:resolution:2023-05");
  assert.equal(detail.response.status, 200);
  const r = detail.body.resolution;
  assert.equal(r.identifier_text, "CIML 2023/05");
  assert.equal(r.meeting.urn, "urn:oiml:ciml:meeting:ciml-58");
  assert.ok(r.browser_url.includes(encodeURIComponent(r.urn)));
  assert.ok(r.bulletin_search_url.includes("bulletin.oimlsmart.org"));

  const alias = await fetchJson(env, "/v1/resolutions/urn:oiml:ciml:resolution:2023-05");
  assert.equal(alias.body.resolution.urn, "urn:oiml:doc:ciml:resolution:2023-05");

  const slug = await fetchJson(env, "/v1/resolutions/ciml-resolution-2023-05");
  assert.equal(slug.body.resolution.urn, "urn:oiml:doc:ciml:resolution:2023-05");

  const ld = await fetchJson(env, "/v1/resolutions/urn:oiml:doc:ciml:resolution:2023-05", { headers: { accept: "application/ld+json" } });
  assert.equal(ld.response.headers.get("content-type"), "application/ld+json; charset=utf-8");
  assert.equal(ld.body["@id"], "urn:oiml:doc:ciml:resolution:2023-05");

  const ttl = await fetchWorker(env, "/v1/resolutions/ciml-resolution-2023-05?format=turtle");
  assert.equal(ttl.headers.get("content-type"), "text/turtle; charset=utf-8");
  assert.match(await ttl.text(), /schema:DigitalDocument/);

  const missing = await fetchJson(env, "/v1/resolutions/no-such");
  assert.equal(missing.response.status, 404);
});

test("meetings list and detail include agenda and linked resolutions", async () => {
  const list = await fetchJson(env, "/v1/meetings?q=elections");
  assert.equal(list.response.status, 200);
  assert.equal(list.body.total, 1);
  const detail = await fetchJson(env, "/v1/meetings/urn:oiml:ciml:meeting:ciml-58");
  assert.equal(detail.body.meeting.urn, "urn:oiml:ciml:meeting:ciml-58");
  assert.equal(detail.body.meeting.linked_resolutions.length, 1);
  const ld = await fetchJson(env, "/v1/meetings/urn:oiml:ciml:meeting:ciml-58", { headers: { accept: "application/ld+json" } });
  assert.equal(ld.body["@type"], "Event");
  const short = await fetchJson(env, "/v1/meetings/ciml-58");
  assert.equal(short.body.meeting.urn, "urn:oiml:ciml:meeting:ciml-58");
});

test("URN endpoint redirects browsers and negotiates data formats", async () => {
  const browser = await fetchWorker(env, "/urn/urn%3Aoiml%3Adoc%3Aciml%3Aresolution%3A2023-05", { headers: { accept: "text/html" } });
  assert.equal(browser.status, 301);
  assert.match(browser.headers.get("location"), /\/resolutions\/en\/decisions\/urn%3Aoiml%3Adoc%3Aciml%3Aresolution%3A2023-05$/);
  const json = await fetchJson(env, "/urn/urn%3Aoiml%3Adoc%3Aciml%3Aresolution%3A2023-05", { headers: { accept: "application/json" } });
  assert.equal(json.body.resolution.urn, "urn:oiml:doc:ciml:resolution:2023-05");
  const meeting = await fetchJson(env, "/urn/urn%3Aoiml%3Aciml%3Ameeting%3Aciml-58", { headers: { accept: "application/json" } });
  assert.equal(meeting.body.meeting.urn, "urn:oiml:ciml:meeting:ciml-58");
  const alias = await fetchJson(env, "/urn/urn%3Aoiml%3Aconference%3Aresolution%3A15.01", { headers: { accept: "application/json" } });
  assert.equal(alias.body.resolution.urn, "urn:oiml:doc:conf:resolution:15.01");
  const missing = await fetchWorker(env, "/urn/urn%3Aoiml%3Anope%3A1", { headers: { accept: "application/json" } });
  assert.equal(missing.status, 404);
});

test("MCP exposes tools/list and tool calls", async () => {
  const init = await fetchJson(env, "/mcp", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } }),
  });
  assert.equal(init.body.result.protocolVersion, "2025-03-26");
  const tools = await fetchJson(env, "/mcp", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
  });
  assert.deepEqual(tools.body.result.tools.map((t) => t.name), ["search_resolutions", "get_resolution", "get_meeting"]);
  const call = await fetchJson(env, "/mcp", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_resolution", arguments: { urn: "urn:oiml:doc:ciml:resolution:2023-05" } } }),
  });
  assert.equal(call.body.result.structuredContent.urn, "urn:oiml:doc:ciml:resolution:2023-05");
});

test("discovery + editorial review + prefix routing", async () => {
  const openapi = await fetchJson(env, "/openapi.json");
  assert.equal(openapi.body.openapi, "3.1.0");
  const card = await fetchJson(env, "/.well-known/mcp");
  assert.equal(card.body.endpoint, "/mcp");
  const llms = await fetchWorker(env, "/llms.txt");
  assert.match(await llms.text(), /OIML Resolutions API/);
  const review = await fetchJson(env, "/resolutions/v1/editorial/review");
  assert.equal(review.response.status, 200);
  assert.equal(review.body.counts.resolutions, 3);
  const prefixed = await fetchJson(env, "/resolutions/v1/resolutions?limit=1");
  assert.equal(prefixed.response.status, 200);
  assert.equal(prefixed.body.resolutions.length, 1);
});

test("custom domain root falls back to the static site while API routes stay JSON", async () => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => { calls.push(String(url)); return new Response("<html>Resolutions</html>", { status: 200, headers: { "content-type": "text/html" } }); };
  try {
    const env2 = { ...env, PAGES_ORIGIN: "https://resolutions-evv.pages.dev" };
    const res = await fetchWorker(env2, "/");
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /text\/html/);
    assert.equal(calls[0], "https://resolutions-evv.pages.dev/");
    const sub = await fetchWorker(env2, "/en/");
    assert.equal(sub.status, 200);
    assert.equal(calls[1], "https://resolutions-evv.pages.dev/en/");
    const missing = await fetchJson(env2, "/v1/nope");
    assert.equal(missing.response.status, 404);
  } finally { globalThis.fetch = original; }
});
