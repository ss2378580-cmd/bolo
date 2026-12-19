// Reads the fillable fields of any AcroForm PDF and writes values back into it.
import { PDFDocument, PDFName, PDFString, PDFHexString, PDFTextField } from 'pdf-lib'
import { kindOf, type Kind } from './validate'

export type Field = { name: string; label: string; kind: Kind }

const HINDI: Record<string, string> = {
  full_name: 'पूरा नाम', guardian_name: 'पिता / अभिभावक का नाम', dob: 'जन्म तिथि', gender: 'लिंग', mobile: 'मोबाइल नंबर',
  email: 'ईमेल', aadhaar: 'आधार नंबर', address: 'पता', pincode: 'पिन कोड', district: 'ज़िला', state: 'राज्य', course: 'कोर्स / कक्षा',
  institution: 'स्कूल / कॉलेज', marks: 'पिछली परीक्षा के अंक %', income: 'वार्षिक पारिवारिक आय', category: 'श्रेणी',
  account_holder: 'खाताधारक का नाम', account_number: 'बैंक खाता नंबर', ifsc: 'IFSC कोड', bank_name: 'बैंक का नाम', branch: 'शाखा',
}
export const hindiLabel = (name: string) => HINDI[name]

const LABELS: Record<string, string> = {
  full_name: 'Full name', guardian_name: "Father's / guardian's name", dob: 'Date of birth', gender: 'Gender', mobile: 'Mobile',
  email: 'Email', aadhaar: 'Aadhaar number', address: 'Address', pincode: 'PIN code', district: 'District', state: 'State',
  course: 'Course / class', institution: 'School / college', marks: 'Last exam %', income: 'Annual family income (₹)',
  category: 'Category', account_holder: 'Account holder', account_number: 'Account number', ifsc: 'IFSC code', bank_name: 'Bank name', branch: 'Branch',
}

function tooltip(f: PDFTextField): string | undefined {
  const tu = f.acroField.dict.get(PDFName.of('TU'))
  if (tu instanceof PDFString || tu instanceof PDFHexString) return tu.decodeText()
  return undefined
}

const pretty = (n: string) =>
  n.replace(/^(txt|fld|tf|text)[_-]?/i, '').replace(/[_\-.]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim().replace(/^\w/, (c) => c.toUpperCase())

export async function readFields(bytes: ArrayBuffer): Promise<Field[]> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
  return doc
    .getForm()
    .getFields()
    .filter((f): f is PDFTextField => f instanceof PDFTextField)
    .map((f) => {
      const name = f.getName()
      const label = LABELS[name] ?? tooltip(f) ?? pretty(name)
      return { name, label, kind: kindOf(name, label) }
    })
}

export async function fillPdf(bytes: ArrayBuffer, values: Record<string, string>): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const form = doc.getForm()
  for (const f of form.getFields()) {
    if (!(f instanceof PDFTextField)) continue
    const v = values[f.getName()]
    // Standard PDF fonts are Latin-only; anything else is left for the person to write by hand.
    f.setText(v ? v.replace(/[^\x20-\x7E₹]/g, '').replace('₹', 'Rs.') : '')
  }
  return doc.save()
}
