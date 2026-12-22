export function negotiateFormat(
  acceptHeader: string | null,
  formatParam: string | null,
): "json" | "jsonld" | "turtle" {
  if (formatParam !== null && formatParam.trim() !== "") {
    const v = formatParam.trim().toLowerCase();
    if (["jsonld", "json-ld", "ld+json"].includes(v)) return "jsonld";
    if (["turtle", "ttl"].includes(v)) return "turtle";
    if (v === "json") return "json";
    throw new Error(`Unsupported format "${formatParam}"`);
  }
  const accept = (acceptHeader ?? "").toLowerCase();
  if (accept.includes("text/turtle") || accept.includes("application/turtle")) return "turtle";
  if (accept.includes("application/ld+json")) return "jsonld";
  return "json";
}

export const FORMAT_CONTENT_TYPE: Record<string, string> = {
  json: "application/json; charset=utf-8",
  jsonld: "application/ld+json; charset=utf-8",
  turtle: "text/turtle; charset=utf-8",
};

function escapeTurtle(value: unknown): string {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "");
}

export function resolutionJsonLd(record: Record<string, unknown>, browserUrl: string): Record<string, unknown> {
  return {
    "@context": {
      "@vocab": "https://schema.org/",
      oiml: "https://www.oimlsmart.org/ns/oiml#",
      dcterms: "http://purl.org/dc/terms/",
    },
    "@id": record.urn,
    "@type": "DigitalDocument",
    identifier: record.identifier_text ?? record.identifier,
    url: browserUrl,
    name: record.title_eng ?? record.title_fra ?? record.identifier_text ?? record.identifier,
    inLanguage: record.title_eng ? "en" : "fr",
    dateCreated: record.date_decided,
    oiml: {
      body: record.body,
      kind: record.kind,
      status: record.status,
      doi: record.doi,
      agendaItem: record.agenda_item,
      meetingUrn: record.meeting_urn,
      actionTypes: record.action_types,
      sourceFile: record.source_file,
    },
  };
}

export function meetingJsonLd(record: Record<string, unknown>, browserUrl: string): Record<string, unknown> {
  return {
    "@context": {
      "@vocab": "https://schema.org/",
      oiml: "https://www.oimlsmart.org/ns/oiml#",
      dcterms: "http://purl.org/dc/terms/",
    },
    "@id": record.urn,
    "@type": "Event",
    url: browserUrl,
    name: record.title_eng ?? record.title_fra ?? record.urn,
    startDate: record.scheduled_start,
    endDate: record.scheduled_end,
    eventStatus: record.status,
    oiml: {
      body: record.body,
      ordinal: record.ordinal,
      committee: record.committee_code,
      city: record.city,
      countryCode: record.country_code,
      sourceFile: record.source_file,
    },
  };
}

export function resolutionTurtle(record: Record<string, unknown>, browserUrl: string): string {
  const lines = [
    "@prefix oiml: <https://www.oimlsmart.org/ns/oiml#> .",
    "@prefix dcterms: <http://purl.org/dc/terms/> .",
    "@prefix schema: <https://schema.org/> .",
    "",
    `<${record.urn}> a schema:DigitalDocument ;`,
  ];
  const triples: string[] = [];
  if (record.identifier_text ?? record.identifier) triples.push(`  dcterms:identifier "${escapeTurtle(record.identifier_text ?? record.identifier)}"`);
  if (record.title_eng ?? record.title_fra) triples.push(`  schema:name "${escapeTurtle(record.title_eng ?? record.title_fra)}"@${record.title_eng ? "en" : "fr"}`);
  if (record.date_decided) triples.push(`  schema:dateCreated "${escapeTurtle(record.date_decided)}"`);
  if (record.doi) triples.push(`  oiml:doi "${escapeTurtle(record.doi)}"`);
  triples.push(`  oiml:body "${escapeTurtle(record.body)}"`);
  triples.push(`  schema:url <${browserUrl}>`);
  lines.push(triples.join(" ;\n") + " .");
  return lines.join("\n") + "\n";
}

export function meetingTurtle(record: Record<string, unknown>, browserUrl: string): string {
  const lines = [
    "@prefix oiml: <https://www.oimlsmart.org/ns/oiml#> .",
    "@prefix schema: <https://schema.org/> .",
    "",
    `<${record.urn}> a schema:Event ;`,
  ];
  const triples: string[] = [];
  if (record.title_eng ?? record.title_fra) triples.push(`  schema:name "${escapeTurtle(record.title_eng ?? record.title_fra)}"@${record.title_eng ? "en" : "fr"}`);
  if (record.scheduled_start) triples.push(`  schema:startDate "${escapeTurtle(record.scheduled_start)}"`);
  if (record.scheduled_end) triples.push(`  schema:endDate "${escapeTurtle(record.scheduled_end)}"`);
  triples.push(`  oiml:body "${escapeTurtle(record.body)}"`);
  triples.push(`  schema:url <${browserUrl}>`);
  lines.push(triples.join(" ;\n") + " .");
  return lines.join("\n") + "\n";
}
