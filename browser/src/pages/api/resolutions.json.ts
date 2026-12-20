import type { APIRoute } from 'astro'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parse } from 'yaml'

const DECISIONS_DIR = join(process.cwd(), '..', 'resolutions')

interface CollectionFile {
  metadata?: {
    meeting_urn?: string
    title?: unknown
  }
  decisions?: Array<Record<string, unknown>>
}

export const GET: APIRoute = async () => {
  const files = (await readdir(DECISIONS_DIR))
    .filter((f) => f.endsWith('.yaml') && !f.startsWith('_'))
    .sort()
  const resolutions: Array<Record<string, unknown>> = []
  for (const file of files) {
    const doc = parse(await readFile(join(DECISIONS_DIR, file), 'utf-8')) as CollectionFile
    for (const decision of doc?.decisions ?? []) {
      resolutions.push({
        source_file: file,
        meeting_urn: doc?.metadata?.meeting_urn ?? null,
        ...decision,
      })
    }
  }
  return new Response(
    JSON.stringify({
      schema: 'oiml-resolutions-api/1',
      count: resolutions.length,
      resolutions,
    }, null, 2),
    {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      },
    },
  )
}
