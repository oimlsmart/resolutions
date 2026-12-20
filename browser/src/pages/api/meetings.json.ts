import type { APIRoute } from 'astro'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parse } from 'yaml'

const MEETINGS_DIR = join(process.cwd(), '..', 'edoxen-data', 'meetings')

export const GET: APIRoute = async () => {
  const files = (await readdir(MEETINGS_DIR))
    .filter((f) => (f.endsWith('.yaml') || f.endsWith('.yml')) && !f.startsWith('_'))
    .sort()
  const meetings: Array<Record<string, unknown>> = []
  for (const file of files) {
    const doc = parse(await readFile(join(MEETINGS_DIR, file), 'utf-8'))
    if (doc && typeof doc === 'object' && 'urn' in doc) {
      meetings.push({ source_file: file, ...(doc as Record<string, unknown>) })
    }
  }
  meetings.sort((a, b) => {
    const da = (a.scheduled_date_range as { start?: string } | undefined)?.start ?? ''
    const db = (b.scheduled_date_range as { start?: string } | undefined)?.start ?? ''
    return db.localeCompare(da)
  })
  return new Response(
    JSON.stringify({
      schema: 'oiml-meetings-api/1',
      count: meetings.length,
      meetings,
    }, null, 2),
    {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      },
    },
  )
}
