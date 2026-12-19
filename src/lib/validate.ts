// Deterministic checks the AI cannot fake. Speech recognition mishears digits;
// these catch it and tell the person exactly what to repeat.

const D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7], [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3], [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
]
const P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7], [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
]
const INV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9]

/** Verhoeff checksum: the last digit of every Aadhaar number. Catches any single wrong digit and swapped neighbours. */
export function verhoeffValid(num: string): boolean {
  let c = 0
  const digits = num.split('').reverse().map(Number)
  for (let i = 0; i < digits.length; i++) c = D[c][P[i % 8][digits[i]]]
  return c === 0
}
export function verhoeffDigit(num: string): number {
  let c = 0
  const digits = num.split('').reverse().map(Number)
  for (let i = 0; i < digits.length; i++) c = D[c][P[(i + 1) % 8][digits[i]]]
  return INV[c]
}

export type Kind = 'aadhaar' | 'mobile' | 'pincode' | 'ifsc' | 'email' | 'date' | 'pan' | 'account' | 'number' | 'text'

export function kindOf(name: string, label = ''): Kind {
  const s = `${name} ${label}`.toLowerCase()
  if (/aadh?a+r|adhaar|\buid\b/.test(s)) return 'aadhaar'
  if (/ifsc/.test(s)) return 'ifsc'
  if (/\bpan\b/.test(s)) return 'pan'
  if (/pin ?code|pincode|postal|\bzip\b/.test(s)) return 'pincode'
  if (/mobile|phone|contact no/.test(s)) return 'mobile'
  if (/e-?mail/.test(s)) return 'email'
  if (/dob|birth|\bdate\b/.test(s)) return 'date'
  if (/account.?(no|number)|a\/c/.test(s)) return 'account'
  if (/income|marks|percent|amount|salary/.test(s)) return 'number'
  return 'text'
}

export type Check = { ok: boolean; value: string; message?: string; say?: string }

const DIGITS = (v: string) => v.replace(/\D/g, '')

export function normalise(kind: Kind, raw: string): Check {
  const v = raw.trim()
  if (!v) return { ok: true, value: '' }
  switch (kind) {
    case 'aadhaar': {
      const d = DIGITS(v)
      if (d.length !== 12) return { ok: false, value: d, message: `Aadhaar needs 12 digits, heard ${d.length}`, say: 'Aadhaar number mein 12 ank hone chahiye. Kripya dobara boliye.' }
      if (/^[01]/.test(d)) return { ok: false, value: fmtAadhaar(d), message: 'Aadhaar never starts with 0 or 1', say: 'Aadhaar number 0 ya 1 se shuru nahi hota. Kripya dobara boliye.' }
      if (!verhoeffValid(d)) return { ok: false, value: fmtAadhaar(d), message: 'Checksum failed: one digit was probably misheard', say: 'Aadhaar number ka ek ank galat suna gaya. Kripya dheere dheere dobara boliye.' }
      return { ok: true, value: fmtAadhaar(d), message: 'Checksum verified' }
    }
    case 'mobile': {
      let d = DIGITS(v)
      if (d.length === 12 && d.startsWith('91')) d = d.slice(2)
      if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
      if (!/^[6-9]\d{9}$/.test(d)) return { ok: false, value: d, message: 'Indian mobile numbers are 10 digits starting 6-9', say: 'Mobile number 10 ank ka hona chahiye. Kripya dobara boliye.' }
      return { ok: true, value: d, message: 'Valid mobile' }
    }
    case 'pincode': {
      const d = DIGITS(v)
      if (!/^[1-9]\d{5}$/.test(d)) return { ok: false, value: d, message: 'PIN code is 6 digits', say: 'PIN code 6 ank ka hota hai. Kripya dobara boliye.' }
      return { ok: true, value: d }
    }
    case 'ifsc': {
      const s = v.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^([A-Z]{4})O/, '$10')
      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(s)) return { ok: false, value: s, message: 'IFSC is 4 letters, 0, then 6 characters', say: 'IFSC code sahi nahi laga. Kripya akshar alag alag boliye.' }
      return { ok: true, value: s }
    }
    case 'pan': {
      const s = v.toUpperCase().replace(/[^A-Z0-9]/g, '')
      if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(s)) return { ok: false, value: s, message: 'PAN is 5 letters, 4 digits, 1 letter' }
      return { ok: true, value: s, message: 'Valid PAN format' }
    }
    case 'email': {
      const s = v.toLowerCase().replace(/\s+at\s+/g, '@').replace(/\s+dot\s+/g, '.').replace(/\s/g, '')
      if (!/^[^@]+@[^@]+\.[a-z]{2,}$/.test(s)) return { ok: false, value: s, message: 'Email looks incomplete' }
      return { ok: true, value: s }
    }
    case 'date': {
      const m = v.match(/^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4})$/)
      if (!m) return { ok: false, value: v, message: 'Use DD/MM/YYYY' }
      const [dd, mm, yyyy] = [+m[1], +m[2], +m[3]]
      const dt = new Date(yyyy, mm - 1, dd)
      if (dt.getMonth() !== mm - 1 || dt.getDate() !== dd) return { ok: false, value: v, message: 'That date does not exist' }
      if (yyyy < 1900 || dt > new Date()) return { ok: false, value: v, message: 'Date is out of range' }
      return { ok: true, value: `${String(dd).padStart(2, '0')}/${String(mm).padStart(2, '0')}/${yyyy}` }
    }
    case 'account': {
      const d = DIGITS(v)
      if (d.length < 9 || d.length > 18) return { ok: false, value: d, message: 'Bank account numbers are 9 to 18 digits' }
      return { ok: true, value: d }
    }
    case 'number': {
      const n = v.replace(/[,₹\s]|rs\.?/gi, '')
      if (!/^\d+(\.\d+)?%?$/.test(n)) return { ok: false, value: v, message: 'Expected a number' }
      return { ok: true, value: n }
    }
    default:
      return { ok: true, value: v.replace(/\s+/g, ' ') }
  }
}

const fmtAadhaar = (d: string) => d.replace(/(\d{4})(\d{4})(\d{4})/, '$1 $2 $3')

/** found: record exists · missing: the registry says it doesn't exist · offline: couldn't ask (never treated as wrong). */
export type Lookup<T> = { status: 'found'; data: T } | { status: 'missing' } | { status: 'offline' }

// Official records don't change minute to minute: cache answers on this device.
function cached<T>(key: string, get: () => Promise<Lookup<T>>): Promise<Lookup<T>> {
  try {
    const hit = localStorage.getItem(key)
    if (hit) return Promise.resolve(JSON.parse(hit) as Lookup<T>)
  } catch {
    /* storage unavailable */
  }
  return get().then((res) => {
    if (res.status !== 'offline') {
      try {
        localStorage.setItem(key, JSON.stringify(res))
      } catch {
        /* ignore */
      }
    }
    return res
  })
}

async function fetchRetry(url: string): Promise<Response | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const ctl = new AbortController()
      const t = setTimeout(() => ctl.abort(), 5000)
      const r = await fetch(url, { signal: ctl.signal })
      clearTimeout(t)
      return r
    } catch {
      await new Promise((ok) => setTimeout(ok, 400 * (attempt + 1)))
    }
  }
  return null
}

export function lookupPin(pin: string): Promise<Lookup<{ district: string; state: string }>> {
  return cached<{ district: string; state: string }>(`bolo:pin:${pin}`, async () => {
    const r = await fetchRetry(`https://api.postalpincode.in/pincode/${pin}`)
    if (!r || !r.ok) return { status: 'offline' }
    try {
      const j = (await r.json()) as { Status: string; PostOffice?: { District: string; State: string }[] }[]
      const po = j[0]?.Status === 'Success' ? j[0].PostOffice?.[0] : undefined
      return po ? { status: 'found', data: { district: po.District, state: po.State } } : { status: 'missing' }
    } catch {
      return { status: 'offline' }
    }
  })
}

export function lookupIfsc(ifsc: string): Promise<Lookup<{ bank: string; branch: string }>> {
  return cached<{ bank: string; branch: string }>(`bolo:ifsc:${ifsc}`, async () => {
    const r = await fetchRetry(`https://ifsc.razorpay.com/${ifsc}`)
    if (!r) return { status: 'offline' }
    if (r.status === 404) return { status: 'missing' }
    if (!r.ok) return { status: 'offline' }
    try {
      const j = (await r.json()) as { BANK: string; BRANCH: string }
      return { status: 'found', data: { bank: j.BANK, branch: j.BRANCH.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) } }
    } catch {
      return { status: 'offline' }
    }
  })
}
