// Generates public/sample-form.pdf: a generic fillable scholarship form used for demos.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { writeFileSync } from 'node:fs'

const doc = await PDFDocument.create()
const page = doc.addPage([595, 842])
const font = await doc.embedFont(StandardFonts.Helvetica)
const bold = await doc.embedFont(StandardFonts.HelveticaBold)
const form = doc.getForm()
const ink = rgb(0.1, 0.12, 0.16)
const muted = rgb(0.42, 0.45, 0.5)

page.drawRectangle({ x: 0, y: 772, width: 595, height: 70, color: rgb(0.11, 0.2, 0.42) })
page.drawText('SCHOLARSHIP APPLICATION FORM', { x: 40, y: 808, size: 18, font: bold, color: rgb(1, 1, 1) })
page.drawText('Merit-cum-means scholarship 2026-27  ·  Sample form for demonstration', { x: 40, y: 788, size: 9.5, font, color: rgb(0.85, 0.88, 0.95) })

const sections = [
  ['A. Applicant details', [
    ['full_name', 'Full name of applicant', 1], ['guardian_name', "Father's / guardian's name", 1],
    ['dob', 'Date of birth (DD/MM/YYYY)', 0.5], ['gender', 'Gender', 0.5],
    ['mobile', 'Mobile number', 0.5], ['email', 'Email', 0.5],
    ['aadhaar', 'Aadhaar number', 1],
  ]],
  ['B. Address', [
    ['address', 'House no., street, locality', 1],
    ['pincode', 'PIN code', 0.33], ['district', 'District', 0.33], ['state', 'State', 0.34],
  ]],
  ['C. Education and income', [
    ['course', 'Course / class', 0.5], ['institution', 'School / college', 0.5],
    ['marks', 'Last exam percentage', 0.5], ['income', 'Annual family income (Rs.)', 0.5],
    ['category', 'Category (General/OBC/SC/ST/EWS)', 1],
  ]],
  ['D. Bank details (for scholarship transfer)', [
    ['account_holder', 'Account holder name', 0.5], ['account_number', 'Bank account number', 0.5],
    ['ifsc', 'IFSC code', 0.33], ['bank_name', 'Bank name', 0.33], ['branch', 'Branch', 0.34],
  ]],
]

let y = 742
const X = 40, W = 515, H = 22, GAP = 10
for (const [title, fields] of sections) {
  page.drawText(title, { x: X, y, size: 11, font: bold, color: ink })
  page.drawLine({ start: { x: X, y: y - 5 }, end: { x: X + W, y: y - 5 }, thickness: 0.6, color: muted })
  y -= 22
  let rowX = X, used = 0
  for (const [name, label, frac] of fields) {
    const w = W * frac - (frac < 1 ? GAP * (1 - frac) : 0)
    if (used + frac > 1.001) { y -= 44; rowX = X; used = 0 }
    page.drawText(label, { x: rowX, y, size: 8, font, color: muted })
    const tf = form.createTextField(name)
    tf.addToPage(page, { x: rowX, y: y - H - 4, width: w, height: H, borderColor: rgb(0.7, 0.73, 0.78), borderWidth: 0.8, backgroundColor: rgb(0.97, 0.98, 1), font })
    tf.setFontSize(10)
    rowX += w + GAP; used += frac
  }
  y -= 62
}
page.drawText('Declaration: I certify that the information given above is true to the best of my knowledge.', { x: X, y: y + 6, size: 8.5, font, color: ink })
page.drawText('Signature of applicant: ____________________        Date: ____________', { x: X, y: y - 22, size: 9, font, color: ink })
writeFileSync('public/sample-form.pdf', await doc.save())
console.log('ok', y)
