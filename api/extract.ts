// Vercel function for the hosted version: forwards the prompt to Groq. The key stays on the server.
const MODEL = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile'

export function GET(): Response {
  return Response.json({ ready: Boolean(process.env.GROQ_API_KEY), model: MODEL })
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
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: body.system },
        { role: 'user', content: body.prompt },
      ],
    }),
  })
  if (!r.ok) return Response.json({ error: `Groq error ${r.status}` }, { status: 502 })
  const j = (await r.json()) as { choices?: { message?: { content?: string } }[] }
  return Response.json({ content: j.choices?.[0]?.message?.content ?? '' })
}
