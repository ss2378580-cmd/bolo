import { useEffect, useRef, useState } from 'react'

// Phone browsers can't show a PDF inside a page, so the preview draws each page onto a canvas with pdf.js.
// The legacy build supports older phone browsers. It loads only when the preview first renders, so the first paint stays fast.
type PdfJs = typeof import('pdfjs-dist/legacy/build/pdf.mjs')
let lib: Promise<PdfJs> | null = null
const loadPdfJs = () =>
  (lib ??= Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')]).then(([pdfjs, worker]) => {
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default
    return pdfjs
  }))

export default function PdfView({ data }: { data: Uint8Array | null }) {
  const box = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')

  useEffect(() => {
    const el = box.current
    if (!data || !el) return
    let cancelled = false
    ;(async () => {
      try {
        const pdfjs = await loadPdfJs()
        // pdf.js hands the buffer to its worker, so give it a copy.
        const task = pdfjs.getDocument({ data: data.slice() })
        const doc = await task.promise
        const width = Math.max(240, el.clientWidth - 16)
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const pages: HTMLCanvasElement[] = []
        for (let i = 1; i <= doc.numPages; i++) {
          const page = await doc.getPage(i)
          const viewport = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * dpr })
          const canvas = document.createElement('canvas')
          canvas.width = Math.floor(viewport.width)
          canvas.height = Math.floor(viewport.height)
          // ENABLE draws the filled form fields into the canvas itself (ENABLE_FORMS would expect an HTML layer).
          await page.render({ canvas, viewport, annotationMode: pdfjs.AnnotationMode.ENABLE }).promise
          if (cancelled) break
          pages.push(canvas)
        }
        await task.destroy()
        if (cancelled) return
        el.replaceChildren(...pages)
        setState('ready')
      } catch {
        if (!cancelled) setState('error')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [data])

  return (
    <div className="pdfview">
      {state !== 'ready' && <div className="empty">{state === 'error' ? 'Preview unavailable here. Use Download PDF to see the filled form.' : 'Loading form…'}</div>}
      <div ref={box} className="pages" />
    </div>
  )
}
