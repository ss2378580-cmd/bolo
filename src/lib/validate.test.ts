import { describe, expect, it } from 'vitest'
import { kindOf, normalise, verhoeffDigit, verhoeffValid } from './validate'

describe('verhoeff', () => {
  it('validates numbers built with their own check digit and rejects any single changed digit', () => {
    const base = '23456789012'
    const full = base + verhoeffDigit(base)
    expect(verhoeffValid(full)).toBe(true)
    for (let i = 0; i < 12; i++) {
      const bad = full.slice(0, i) + ((+full[i] + 1) % 10) + full.slice(i + 1)
      expect(verhoeffValid(bad)).toBe(false)
    }
  })
  it('catches swapped neighbouring digits', () => {
    const full = '49872345610' + verhoeffDigit('49872345610')
    const swapped = full[1] + full[0] + full.slice(2)
    expect(verhoeffValid(swapped)).toBe(false)
  })
})

describe('normalise', () => {
  it('formats a valid Aadhaar and flags a misheard one', () => {
    const full = '23456789012' + verhoeffDigit('23456789012')
    expect(normalise('aadhaar', full.split('').join(' '))).toMatchObject({ ok: true, value: full.replace(/(\d{4})(\d{4})(\d{4})/, '$1 $2 $3') })
    const bad = full.slice(0, 11) + ((+full[11] + 3) % 10)
    expect(normalise('aadhaar', bad).ok).toBe(false)
    expect(normalise('aadhaar', '12345').ok).toBe(false)
  })
  it('cleans mobile, IFSC, email and date', () => {
    expect(normalise('mobile', '+91 98765 43210')).toMatchObject({ ok: true, value: '9876543210' })
    expect(normalise('mobile', '12345 67890').ok).toBe(false)
    expect(normalise('ifsc', 'sbin o 000691')).toMatchObject({ ok: true, value: 'SBIN0000691' })
    expect(normalise('email', 'priya sharma at gmail dot com')).toMatchObject({ ok: true, value: 'priyasharma@gmail.com' })
    expect(normalise('date', '5/3/2005')).toMatchObject({ ok: true, value: '05/03/2005' })
    expect(normalise('date', '31/02/2005').ok).toBe(false)
  })
  it('guesses field kinds from names', () => {
    expect(kindOf('aadhaar')).toBe('aadhaar')
    expect(kindOf('applicant_mobile')).toBe('mobile')
    expect(kindOf('txtPin', 'PIN code')).toBe('pincode')
    expect(kindOf('dob')).toBe('date')
    expect(kindOf('full_name')).toBe('text')
  })
})
