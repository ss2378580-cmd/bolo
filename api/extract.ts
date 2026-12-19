// Vercel function for the hosted version: forwards the prompt to Groq. The key stays on the server.
const PRIMARY = process.env.GROQ_MODEL || 'qwen/qwen3.8-27b'
// A free Groq key allows about 100 requests a day per model, and each model has its own allowance.
// When one model is out of quota (429) or unavailable, the next one answers, so the hosted demo keeps working.
// Both backups were checked on the Hindi demo sentences, including fractions like "ढाई लाख" → 250000.
const BACKUPS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b']
export const MODELS = [PRIMARY, ...BACKUPS.filter((m) => m !== PRIMARY)]

export function GET(): Response {
  return Response.json({ ready: Boolean(process.env.GROQ_API_KEY), model: PRIMARY })
}

function ask(key: string, model: string, system: string, prompt: string): Promise<Response> {
  return fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: { type: 'json_object' },
      // gpt-oss models reason before answering; low effort keeps them under a second for this short task.
      ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low' } : {}),
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt },
      ],
    }),
  })
}

export async function POST(req: Request): Promise<Response> {
  const key = process.env.GROQ_API_KEY
  if (!key) return Response.json({ error: 'AI unavailable: GROQ_API_KEY is not set' }, { status: 503 })
  let body: { system?: unknown; prompt?: unknown }
  try {
    body = (await req.json()) as { system?: unknown; prompt?: unknown }
  } catch {
    return Response.json({ error: 'Bad request' }, { status: 400 })
  }
  if (typeof body.system !== 'string' || typeof body.prompt !== 'string' || body.prompt.length > 20000 || body.system.length > 5000) {
    return Response.json({ error: 'Bad request' }, { status: 400 })
  }
  let last = 0
  for (const model of MODELS) {
    let r: Response
    try {
      r = await ask(key, model, body.system, body.prompt)
    } catch {
      last = 0 // network error: try the next model
      continue
    }
    if (r.ok) {
      const j = (await r.json()) as { choices?: { message?: { content?: string } }[] }
      const content = j.choices?.[0]?.message?.content ?? ''
      if (content) return Response.json({ content, model })
      last = 502
      continue
    }
    last = r.status
    if (r.status === 401 || r.status === 403) break // a bad key fails the same way on every model
  }
  const error = last === 429 ? 'The free cloud AI limit is used up for now. Please try again in a few minutes.' : `Groq error ${last || 'network'}`
  return Response.json({ error }, { status: 502 })
}
