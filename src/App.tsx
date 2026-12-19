import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { detectEngines, extract, lastCloudModel, warm, type Engine } from './lib/ai'
import { fillPdf, hindiLabel, readFields, type Field } from './lib/pdf'
import { lookupIfsc, lookupPin, normalise } from './lib/validate'
import PdfView from './PdfView'

type Status = { state: 'ok' | 'warn' | 'auto'; note?: string }
type Log = { id: number; icon: string; text: string; tone?: 'good' | 'warn' | 'info' }
type Lang = 'hi-IN' | 'en-IN'

// Minimal typing for the browser speech API.
type SR = {
  lang: string
  continuous: boolean
  interimResults: boolean
  start: () => void
  stop: () => void
  onresult: ((e: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null
  onend: (() => void) | null
  onerror: ((e: { error: string }) => void) | null
}
const W = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR }
const SRClass = W.SpeechRecognition ?? W.webkitSpeechRecognition

const DEMO_LINES = [
  'मेरा नाम प्रिया शर्मा है, पिताजी का नाम राजेश शर्मा। मेरा जन्म 5 मार्च 2005 को हुआ। मोबाइल नंबर 98765 43210 है।',
  'Main B.Com second year mein hoon, Hansraj College mein. Pichhle saal 86 percent aaye the. Ghar ki aamdani dhai lakh hai, category OBC.',
  'Mera pata hai 24 B, Gali number 3, Jamia Nagar, aur pin code 110025.',
  'Aadhaar number 7341 2598 0624 hai.',
  'Sorry, aadhaar 7341 2598 0644. Account mere naam pe hai, number 3456 7890 1234, IFSC SBIN0000691.',
]

function speak(text: string, lang: Lang, on: boolean) {
  if (!on || !('speechSynthesis' in window)) return
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  const voices = speechSynthesis.getVoices()
  const v = voices.find((x) => x.lang === lang) ?? voices.find((x) => x.lang.startsWith(lang.slice(0, 2)))
  if (v) u.voice = v
  u.lang = lang
  speechSynthesis.speak(u)
}

let logId = 0

export default function App() {
  const [engines, setEngines] = useState<Engine[] | null>(null)
  const [engineIdx, setEngineIdx] = useState(0)
  const engine: Engine | null = engines === null ? null : engines[engineIdx] ?? { kind: 'none' }
  const [pdfBytes, setPdfBytes] = useState<ArrayBuffer | null>(null)
  const [formName, setFormName] = useState('Scholarship application (sample)')
  const [fields, setFields] = useState<Field[]>([])
  const [values, setValues] = useState<Record<string, string>>({})
  const [status, setStatus] = useState<Record<string, Status>>({})
  const [flash, setFlash] = useState<Set<string>>(new Set())
  const [lang, setLang] = useState<Lang>('hi-IN')
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState('')
  const [busy, setBusy] = useState(false)
  const [typed, setTyped] = useState('')
  const [logs, setLogs] = useState<Log[]>([])
  const [pdfData, setPdfData] = useState<Uint8Array | null>(null)
  const [voiceOn, setVoiceOn] = useState(true)
  const [demoStep, setDemoStep] = useState(0)
  const recRef = useRef<SR | null>(null)
  const heardRef = useRef('')
  const valuesRef = useRef(values)
  useEffect(() => {
    valuesRef.current = values
  }, [values])

  const log = useCallback((icon: string, text: string, tone?: Log['tone']) => setLogs((l) => [{ id: ++logId, icon, text, tone }, ...l].slice(0, 40)), [])

  useEffect(() => {
    detectEngines().then((list) => {
      setEngines(list)
      list.forEach(warm)
    })
    fetch('/sample-form.pdf')
      .then((r) => r.arrayBuffer())
      .then(async (b) => {
        setPdfBytes(b)
        setFields(await readFields(b.slice(0)))
      })
    if ('speechSynthesis' in window) speechSynthesis.getVoices()
  }, [])

  // Re-render the filled PDF whenever values change.
  useEffect(() => {
    if (!pdfBytes) return
    const t = setTimeout(async () => {
      setPdfData(await fillPdf(pdfBytes.slice(0), values))
    }, 300)
    return () => clearTimeout(t)
  }, [pdfBytes, values])

  const filled = fields.filter((f) => values[f.name] && status[f.name]?.state !== 'warn').length
  const problems = fields.filter((f) => status[f.name]?.state === 'warn')
  const nextField = problems[0] ?? fields.find((f) => !values[f.name])

  const question = useMemo(() => {
    if (!fields.length) return ''
    if (!nextField) return lang === 'hi-IN' ? 'फ़ॉर्म पूरा हो गया! अब PDF डाउनलोड कर लीजिए।' : 'Form complete! Download the PDF.'
    const st = status[nextField.name]
    const h = hindiLabel(nextField.name)
    if (st?.state === 'warn') return lang === 'hi-IN' ? `${h ?? nextField.label} दोबारा बोलिए — ${st.note}` : `Please repeat your ${nextField.label.toLowerCase()}: ${st.note}`
    return lang === 'hi-IN' ? `अब अपना ${h ?? nextField.label} बताइए` : `Now tell me your ${nextField.label.toLowerCase()}`
  }, [fields, nextField, status, lang])

  const applyValues = useCallback(
    async (incoming: Record<string, string>, source: 'ai' | 'manual') => {
      const byName = new Map(fields.map((f) => [f.name, f]))
      const nextVals: Record<string, string> = {}
      const nextStatus: Record<string, Status> = {}
      const touched: string[] = []
      let sayProblem = ''
      for (const [name, rawIn] of Object.entries(incoming)) {
        const f = byName.get(name)
        if (!f) continue
        // "Account is in my own name" -> copy the applicant's name.
        const self = /^(myself|self|me|mine|my name|khud|apna|mere naam|मेरे नाम|खुद)/i.test(rawIn.trim())
        const raw = self && /holder|name/i.test(f.name + f.label) ? incoming.full_name ?? valuesRef.current.full_name ?? rawIn : rawIn
        const c = normalise(f.kind, raw)
        nextVals[name] = c.value
        touched.push(name)
        if (!c.ok) {
          nextStatus[name] = { state: 'warn', note: c.message }
          log('⚠️', `${f.label}: ${c.message}`, 'warn')
          if (!sayProblem && c.say) sayProblem = c.say
        } else {
          nextStatus[name] = { state: 'ok', note: c.message }
          if (f.kind === 'aadhaar') log('🔐', 'Aadhaar checksum verified (Verhoeff algorithm)', 'good')
        }
      }
      setValues((v) => ({ ...v, ...nextVals }))
      setStatus((s) => ({ ...s, ...nextStatus }))
      setFlash(new Set(touched))
      setTimeout(() => setFlash(new Set()), 1600)

      // Auto-fill from official lookups.
      const pinField = fields.find((f) => f.kind === 'pincode' && nextStatus[f.name]?.state === 'ok')
      if (pinField) {
        const pin = nextVals[pinField.name]
        const look = await lookupPin(pin)
        const d = fields.find((f) => /district|city/i.test(f.name + f.label))
        const st = fields.find((f) => /state/i.test(f.name + f.label))
        if (look.status === 'found') {
          const res = look.data
          const auto: Record<string, string> = {}
          if (d) auto[d.name] = res.district
          if (st) auto[st.name] = res.state
          setValues((v) => ({ ...v, ...auto }))
          setStatus((s) => ({ ...s, [pinField.name]: { state: 'ok', note: 'Found in India Post records' }, ...Object.fromEntries(Object.keys(auto).map((k) => [k, { state: 'auto' as const, note: `Auto-filled from PIN ${pin}` }])) }))
          setFlash((fl) => new Set([...fl, ...Object.keys(auto)]))
          log('📮', `PIN ${pin} → ${res.district}, ${res.state} (India Post)`, 'info')
        } else if (look.status === 'offline') {
          setStatus((s) => ({ ...s, [pinField.name]: { state: 'ok', note: 'Format OK · India Post unreachable, check later' } }))
          log('📡', `Couldn't reach India Post to confirm PIN ${pin}. Kept it; please fill district and state.`, 'info')
        } else {
          setStatus((s) => ({ ...s, [pinField.name]: { state: 'warn', note: 'PIN code not found in India Post records' } }))
          log('⚠️', `PIN ${pin} not found in India Post records`, 'warn')
          if (!sayProblem) sayProblem = 'Yeh PIN code nahi mila. Kripya dobara boliye.'
        }
      }
      const ifscField = fields.find((f) => f.kind === 'ifsc' && nextStatus[f.name]?.state === 'ok')
      if (ifscField) {
        const code = nextVals[ifscField.name]
        const look = await lookupIfsc(code)
        const b = fields.find((f) => /bank.?name/i.test(f.name) || /bank name/i.test(f.label))
        const br = fields.find((f) => /branch/i.test(f.name + f.label))
        if (look.status === 'found') {
          const res = look.data
          const auto: Record<string, string> = {}
          if (b) auto[b.name] = res.bank
          if (br) auto[br.name] = res.branch
          setValues((v) => ({ ...v, ...auto }))
          setStatus((s) => ({ ...s, [ifscField.name]: { state: 'ok', note: 'Real bank branch' }, ...Object.fromEntries(Object.keys(auto).map((k) => [k, { state: 'auto' as const, note: 'Auto-filled from IFSC registry' }])) }))
          setFlash((fl) => new Set([...fl, ...Object.keys(auto)]))
          log('🏦', `IFSC ${code} → ${res.bank}, ${res.branch}`, 'info')
        } else if (look.status === 'offline') {
          setStatus((s) => ({ ...s, [ifscField.name]: { state: 'ok', note: 'Format OK · registry unreachable, check later' } }))
          log('📡', `Couldn't reach the IFSC registry to confirm ${code}. Kept it; please fill bank and branch.`, 'info')
        } else {
          setStatus((s) => ({ ...s, [ifscField.name]: { state: 'warn', note: 'No bank branch has this IFSC' } }))
          log('⚠️', `IFSC ${code} does not exist`, 'warn')
          if (!sayProblem) sayProblem = 'Yeh IFSC code kisi bank ka nahi hai. Kripya dobara boliye.'
        }
      }
      if (sayProblem) speak(sayProblem, 'hi-IN', voiceOn)
      if (source === 'ai' && touched.length === 0) log('🤔', 'No form details in that. Try again?', 'warn')
    },
    [fields, log, voiceOn],
  )

  const understand = useCallback(
    async (said: string) => {
      const text = said.trim()
      if (!text || !engine) return
      setBusy(true)
      log('🗣️', `“${text}”`)
      const t0 = performance.now()
      try {
        const got = await extract(engine, fields, valuesRef.current, text)
        const n = Object.keys(got).length
        const secs = ((performance.now() - t0) / 1000).toFixed(1)
        log('✨', `Understood ${n} field${n === 1 ? '' : 's'} in ${secs}s ${engine.kind === 'local' ? 'on this laptop' : engine.kind === 'cloud' && lastCloudModel && lastCloudModel !== engine.model ? `via cloud AI (backup model ${lastCloudModel})` : 'via cloud AI'}`, 'good')
        await applyValues(got, 'ai')
      } catch (e) {
        log('❌', (e as Error).message, 'warn')
      } finally {
        setBusy(false)
      }
    },
    [engine, fields, applyValues, log],
  )

  // Speak the next question after each change.
  const lastSpoken = useRef('')
  useEffect(() => {
    if (!question || busy || listening || question === lastSpoken.current || (filled === 0 && !problems.length)) return
    const t = setTimeout(() => {
      if (!problems.length) speak(question, lang, voiceOn)
      lastSpoken.current = question
    }, 1200)
    return () => clearTimeout(t)
  }, [question, busy, listening, filled, lang, voiceOn, problems.length])

  const toggleMic = () => {
    if (!SRClass) {
      log('🎙️', 'Voice input needs Chrome or Edge. You can type below instead.', 'warn')
      return
    }
    if (listening) {
      recRef.current?.stop()
      return
    }
    if ('speechSynthesis' in window) speechSynthesis.cancel()
    const rec = new SRClass()
    rec.lang = lang
    rec.continuous = true
    rec.interimResults = true
    heardRef.current = ''
    rec.onresult = (e) => {
      let fin = ''
      let inter = ''
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i]
        if (r.isFinal) fin += r[0].transcript + ' '
        else inter += r[0].transcript
      }
      heardRef.current = (fin + inter).trim()
      setInterim(heardRef.current)
    }
    rec.onerror = (e) => {
      if (e.error !== 'no-speech' && e.error !== 'aborted') log('🎙️', `Microphone: ${e.error}`, 'warn')
    }
    rec.onend = () => {
      setListening(false)
      const said = heardRef.current.trim()
      setInterim('')
      if (said) understand(said)
    }
    recRef.current = rec
    rec.start()
    setListening(true)
  }

  const onUpload = async (file: File) => {
    try {
      const b = await file.arrayBuffer()
      const fs = await readFields(b.slice(0))
      if (!fs.length) {
        log('📄', `${file.name} has no fillable fields. Bolo works with fillable PDF forms.`, 'warn')
        return
      }
      setPdfBytes(b)
      setFields(fs)
      setValues({})
      setStatus({})
      setFormName(file.name.replace(/\.pdf$/i, ''))
      log('📄', `Loaded ${file.name}: found ${fs.length} fields`, 'info')
    } catch {
      log('📄', `Could not read ${file.name}`, 'warn')
    }
  }

  const download = async () => {
    if (!pdfBytes) return
    const out = await fillPdf(pdfBytes.slice(0), values)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([out as BlobPart], { type: 'application/pdf' }))
    a.download = `${formName.replace(/[^\w-]+/g, '-')}-filled.pdf`
    a.click()
    log('⬇️', 'Downloaded the filled form', 'good')
  }

  const reset = () => {
    setValues({})
    setStatus({})
    setLogs([])
    setDemoStep(0)
    lastSpoken.current = ''
  }

  const pct = fields.length ? Math.round((filled / fields.length) * 100) : 0
  const engineLabel =
    engine === null ? 'Checking AI…' : engine.kind === 'local' ? `On this laptop · ${engine.model}` : engine.kind === 'cloud' ? `Cloud AI · ${engine.model}` : 'AI unavailable'
  const greeting =
    lang === 'hi-IN' ? 'नमस्ते! अपने बारे में बताइए — नाम, जन्म तिथि, मोबाइल… जो याद हो, एक साथ बोल दीजिए।' : 'Hi! Tell me about yourself — name, date of birth, mobile… say it all at once.'

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <img src="/icon.svg" alt="" width={36} height={36} />
          <div>
            <div className="name">Bolo</div>
            <div className="tag">बोलो, फ़ॉर्म भर जाएगा · Speak it. The form fills itself.</div>
          </div>
        </div>
        <div className="top-right">
          {engines && engines.length > 1 ? (
            <div className="engine-switch" role="group" aria-label="AI engine">
              {engines.map((e, i) => (
                <button key={e.kind} className={`${e.kind} ${i === engineIdx ? 'sel' : ''}`} onClick={() => setEngineIdx(i)} title={e.kind === 'local' ? 'Runs on this computer: nothing leaves it' : 'Runs on Groq cloud: for phones and scale'}>
                  <span className="dot" />
                  {e.kind === 'local' ? `On this laptop · ${e.model}` : e.kind === 'cloud' ? `Cloud · ${e.model.replace(/^.*\//, '')}` : ''}
                </button>
              ))}
            </div>
          ) : (
            <span className={`engine ${engine?.kind ?? ''}`}>
              <span className="dot" />
              {engineLabel}
            </span>
          )}
          <button className="ghost icon" onClick={() => setVoiceOn((v) => !v)} title={voiceOn ? 'Mute spoken prompts' : 'Turn on spoken prompts'}>
            {voiceOn ? '🔊' : '🔇'}
          </button>
        </div>
      </header>

      <main className="grid">
        <section className="panel form-panel">
          <div className="panel-head">
            <div>
              <div className="eyebrow">Form</div>
              <h2>{formName}</h2>
            </div>
            <label className="ghost upload">
              Use your own PDF
              <input type="file" accept="application/pdf" hidden onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = '' // so choosing the same PDF again still triggers a reload
                  if (file) onUpload(file)
                }} />
            </label>
          </div>
          <div className="progress">
            <div className="bar">
              <i style={{ width: `${pct}%` }} />
            </div>
            <span>
              {filled}/{fields.length} filled{problems.length ? ` · ${problems.length} to fix` : ''}
            </span>
          </div>
          <div className="fields">
            {fields.map((f) => {
              const st = status[f.name]
              const isNext = nextField?.name === f.name
              return (
                <label key={f.name} className={`field ${st?.state ?? ''} ${flash.has(f.name) ? 'flash' : ''} ${isNext ? 'next' : ''}`}>
                  <span className="lbl">
                    {f.label}
                    {hindiLabel(f.name) && <em>{hindiLabel(f.name)}</em>}
                  </span>
                  <input
                    value={values[f.name] ?? ''}
                    placeholder={isNext ? 'Listening for this…' : ''}
                    onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
                    onBlur={(e) => e.target.value && applyValues({ [f.name]: e.target.value }, 'manual')}
                  />
                  {st?.note && (
                    <span className="badge">
                      {st.state === 'ok' ? '✓' : st.state === 'auto' ? '⚡' : '!'} {st.note}
                    </span>
                  )}
                </label>
              )
            })}
          </div>
        </section>

        <section className="center">
          <div className="ask">
            <div className="eyebrow">Bolo asks</div>
            <p className="q">{fields.length ? (filled === 0 && !problems.length ? greeting : question) : '…'}</p>
          </div>

          <button className={`mic ${listening ? 'on' : ''} ${busy ? 'busy' : ''}`} onClick={toggleMic} disabled={busy || engine?.kind === 'none'} aria-label={listening ? 'Stop listening' : 'Start speaking'}>
            <span className="ring" />
            <span className="ring r2" />
            <svg viewBox="0 0 24 24" width="46" height="46" aria-hidden>
              {listening ? (
                <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" />
              ) : (
                <path fill="currentColor" d="M12 14a3 3 0 0 0 3-3V5a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z" />
              )}
            </svg>
          </button>
          <div className="mic-hint">{busy ? 'Understanding…' : listening ? 'Listening… tap to finish' : engine?.kind === 'none' ? 'AI unavailable' : 'Tap and speak'}</div>

          <div className="langs">
            <button className={lang === 'hi-IN' ? 'sel' : ''} onClick={() => setLang('hi-IN')}>
              हिंदी / Hinglish
            </button>
            <button className={lang === 'en-IN' ? 'sel' : ''} onClick={() => setLang('en-IN')}>
              English
            </button>
          </div>

          <div className={`heard ${interim ? 'show' : ''}`}>{interim || ' '}</div>

          <form
            className="type"
            onSubmit={(e) => {
              e.preventDefault()
              understand(typed)
              setTyped('')
            }}
          >
            <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="…or type what you would say" disabled={busy} />
            <button disabled={busy || !typed.trim()}>Fill</button>
          </form>
          <div className="demo-row">
            <button
              className="ghost small"
              disabled={busy || demoStep >= DEMO_LINES.length || engine?.kind === 'none'}
              onClick={() => {
                const line = DEMO_LINES[demoStep]
                setDemoStep((s) => s + 1)
                understand(line)
              }}
            >
              {demoStep >= DEMO_LINES.length ? 'Demo done' : `▶ Demo line ${demoStep + 1}/${DEMO_LINES.length}`}
            </button>
            <button className="ghost small" onClick={reset}>
              Reset
            </button>
          </div>

          <div className="log">
            <div className="eyebrow">What Bolo did</div>
            {logs.length === 0 && <div className="empty">Every check and lookup shows up here.</div>}
            {logs.map((l) => (
              <div key={l.id} className={`row ${l.tone ?? ''}`}>
                <span>{l.icon}</span>
                <span>{l.text}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="panel preview">
          <div className="panel-head">
            <div>
              <div className="eyebrow">Live PDF</div>
              <h2>Ready to print or upload</h2>
            </div>
            <button className="primary" onClick={download} disabled={!filled}>
              Download PDF
            </button>
          </div>
          <PdfView data={pdfData} />
        </section>
      </main>
      <footer className="foot">
        {engine?.kind === 'cloud' ? 'Your details are understood by a cloud AI.' : 'Your details are understood by an AI model running on this computer.'} Aadhaar, mobile, PIN, IFSC and dates are checked with exact rules and official records, never guessed. Voice-to-text uses your browser’s speech service.
      </footer>
    </div>
  )
}
