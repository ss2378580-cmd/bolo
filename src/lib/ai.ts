// Turns what the person said (Hindi, English or Hinglish) into form field values.
// Local engine: Ollama on this laptop, so personal details never leave it.
// Cloud engine (deployed site): /api/extract -> Groq.
import type { Field } from './pdf'

export type Engine = { kind: 'local'; model: string } | { kind: 'cloud'; model: string } | { kind: 'none' }

const OLLAMA = 'http://localhost:11434'
const PREFERRED = ['qwen3:8b', 'qwen3', 'llama3.1', 'gemma3', 'qwen2.5', 'llama3.2', 'mistral']

const isLocalHost = () => ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)

/** Every engine available here: on-device first (only probed when running on this computer), then cloud. */
export async function detectEngines(): Promise<Engine[]> {
  const found: Engine[] = []
  const local = (async () => {
    if (!isLocalHost()) return
    try {
      const ctl = new AbortController()
      const t = setTimeout(() => ctl.abort(), 1500)
      const r = await fetch(`${OLLAMA}/api/tags`, { signal: ctl.signal })
      clearTimeout(t)
      if (r.ok) {
        const names = (((await r.json()) as { models?: { name: string }[] }).models ?? []).map((m) => m.name).filter((n) => !/embed/i.test(n))
        const model = PREFERRED.map((p) => names.find((n) => n.startsWith(p))).find(Boolean) ?? names[0]
        if (model) found.unshift({ kind: 'local', model })
      }
    } catch {
      /* Ollama not running */
    }
  })()
  const cloud = (async () => {
    try {
      const r = await fetch('/api/extract')
      if (r.ok) {
        const j = (await r.json()) as { ready?: boolean; model?: string }
        if (j.ready) found.push({ kind: 'cloud', model: j.model ?? 'Groq' })
      }
    } catch {
      /* no server function */
    }
  })()
  await Promise.all([local, cloud])
  return found.sort((a) => (a.kind === 'local' ? -1 : 1))
}

export const SYSTEM = `You fill government and college forms for people in India who speak Hindi, English or Hinglish.
You get the form's fields, the values filled so far, and what the person just said (it may be in Devanagari script).
Return a JSON object mapping field names to values, ONLY for fields the person just gave or corrected.
Rules:
- Write names, places and text in English (Latin script), properly capitalised. "प्रिया शर्मा" -> "Priya Sharma".
- Dates as DD/MM/YYYY. "5 March 2005" or "पांच मार्च दो हज़ार पांच" -> "05/03/2005".
- Numbers as plain digits with no spaces: phone, Aadhaar, account numbers, PIN codes. Convert spoken Hindi or English number words to digits ("do lakh pachaas hazaar" -> "250000", "nau aath saat" -> "987"). Hindi fractions: "dedh lakh"/"डेढ़ लाख" = 150000, "dhai lakh"/"ढाई लाख" = 250000, "sawa" = +0.25, "saadhe"/"साढ़े" = +0.5 (saadhe teen lakh = 350000).
- IFSC: letters and digits only, uppercase.
- Gender: Male, Female or Other. Category: General, OBC, SC, ST or EWS.
- If the person corrects something ("nahi, mera PIN ... hai"), return the corrected value.
- Never invent or guess a value that was not said. If the account holder is "myself"/"khud", use the full name.
Return JSON only.`

export function buildPrompt(fields: Field[], values: Record<string, string>, said: string) {
  const list = fields.map((f) => `- ${f.name}: ${f.label}${values[f.name] ? ` (current: ${values[f.name]})` : ''}`).join('\n')
  return `Form fields:\n${list}\n\nThe person said:\n"""${said}"""`
}

export function parseJson(text: string): Record<string, string> {
  const t = text.replace(/<think>[\s\S]*?<\/think>/g, '').trim()
  let o: unknown
  try {
    o = JSON.parse(t)
  } catch {
    const a = t.indexOf('{')
    const b = t.lastIndexOf('}')
    if (a < 0 || b <= a) throw new Error('The AI did not return valid JSON')
    o = JSON.parse(t.slice(a, b + 1))
  }
  const out: Record<string, string> = {}
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (v !== null && v !== undefined && String(v).trim()) out[k] = String(v).trim()
  return out
}

/** Which cloud model answered last: the server switches to a backup model when the main one is out of free quota. */
export let lastCloudModel = ''

export async function extract(engine: Engine, fields: Field[], values: Record<string, string>, said: string): Promise<Record<string, string>> {
  const prompt = buildPrompt(fields, values, said)
  const allowed = new Set(fields.map((f) => f.name))
  const keep = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).filter(([k]) => allowed.has(k)))
  if (engine.kind === 'local') {
    const schema = { type: 'object', properties: Object.fromEntries(fields.map((f) => [f.name, { type: 'string' }])) }
    const r = await fetch(`${OLLAMA}/api/chat`, {
      method: 'POST',
      body: JSON.stringify({
        model: engine.model,
        stream: false,
        think: false,
        format: schema,
        keep_alive: '30m',
        options: { temperature: 0, num_ctx: 4096 },
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: prompt },
        ],
      }),
    })
    if (!r.ok) throw new Error(`Local AI error ${r.status}`)
    const j = (await r.json()) as { message?: { content?: string } }
    return keep(parseJson(j.message?.content ?? ''))
  }
  if (engine.kind === 'cloud') {
    const r = await fetch('/api/extract', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ system: SYSTEM, prompt }) })
    const j = (await r.json()) as { content?: string; error?: string; model?: string }
    if (!r.ok || !j.content) throw new Error(j.error ?? `Cloud AI error ${r.status}`)
    lastCloudModel = j.model ?? ''
    return keep(parseJson(j.content))
  }
  throw new Error('AI unavailable: start Ollama on this computer, or set GROQ_API_KEY on the server.')
}

/** Warm the local model so the first real request is fast. */
export function warm(engine: Engine) {
  if (engine.kind !== 'local') return
  fetch(`${OLLAMA}/api/chat`, { method: 'POST', body: JSON.stringify({ model: engine.model, messages: [], keep_alive: '30m' }) }).catch(() => {})
}
