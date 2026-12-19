// Underscore prefix: Vercel does not turn this file into an endpoint.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

let api: typeof import('./extract')
beforeAll(async () => {
  process.env.GROQ_API_KEY = 'test-key'
  delete process.env.GROQ_MODEL
  api = await import('./extract')
})
afterEach(() => vi.unstubAllGlobals())

const post = () => api.POST(new Request('http://x/api/extract', { method: 'POST', body: JSON.stringify({ system: 's', prompt: 'p' }) }))
const groq = (status: number, content = '{"full_name":"Priya Sharma"}') =>
  new Response(JSON.stringify(status === 200 ? { choices: [{ message: { content } }] } : { error: { message: 'x' } }), { status })
const stubFetch = (...replies: Response[]) => {
  const f = vi.fn()
  replies.forEach((r) => f.mockResolvedValueOnce(r))
  vi.stubGlobal('fetch', f)
  return f
}
const modelsAsked = (f: ReturnType<typeof vi.fn>) => f.mock.calls.map((c) => JSON.parse((c[1] as RequestInit).body as string).model)

describe('cloud AI fallback', () => {
  it('uses the main model when it answers', async () => {
    const f = stubFetch(groq(200))
    const j = await (await post()).json()
    expect(j).toEqual({ content: '{"full_name":"Priya Sharma"}', model: 'qwen/qwen3.8-27b' })
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('switches to a backup model when the main one is out of free quota', async () => {
    const f = stubFetch(groq(429), groq(200))
    const res = await post()
    expect(res.status).toBe(200)
    expect((await res.json()).model).toBe('openai/gpt-oss-120b')
    expect(modelsAsked(f)).toEqual(['qwen/qwen3.8-27b', 'openai/gpt-oss-120b'])
  })

  it('tries every model, then explains the limit in plain words', async () => {
    const f = stubFetch(groq(429), groq(429), groq(429))
    const res = await post()
    expect(res.status).toBe(502)
    expect((await res.json()).error).toMatch(/limit is used up/)
    expect(f).toHaveBeenCalledTimes(3)
  })

  it('stops at once on a bad key instead of trying every model', async () => {
    const f = stubFetch(groq(401))
    expect((await (await post()).json()).error).toBe('Groq error 401')
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('moves on after a network error or an empty answer', async () => {
    const f = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(groq(200, '')).mockResolvedValueOnce(groq(200))
    vi.stubGlobal('fetch', f)
    expect((await (await post()).json()).model).toBe('openai/gpt-oss-20b')
  })
})
