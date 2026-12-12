export interface PrintOptions {
  fileName?: string
  title?: string
  onBeforePrint?: () => void
  onAfterPrint?: () => void
  cleanupDelay?: number
  printDelay?: number
  copies?: number
  duplex?: boolean
  color?: boolean
  paperSize?: string
  orientation?: 'portrait' | 'landscape'
  margins?: { top?: string; right?: string; bottom?: string; left?: string }
}
export interface IframePrintConfig {
  html: string
  title: string
  printDelay: number
  cleanupDelay: number
  onBeforePrint?: () => void
  onAfterPrint?: () => void
}
function createHiddenIframe(title: string): HTMLIFrameElement {
  const iframe = document.createElement('iframe')
  iframe.style.position = 'absolute'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = '0'
  iframe.style.visibility = 'hidden'
  iframe.setAttribute('title', title)
  iframe.setAttribute('aria-hidden', 'true')
  document.body.appendChild(iframe)
  return iframe
}
function writeIframeContent(iframe: HTMLIFrameElement, html: string): Document | null {
  const doc = iframe.contentWindow?.document ?? null
  if (!doc) return null
  doc.open()
  doc.write(html)
  doc.close()
  return doc
}
let activePrintIframe: HTMLIFrameElement | null = null

function waitForDocReady(doc: Document, maxWaitMs: number): Promise<void> {
  const cap = Math.max(120, Math.min(maxWaitMs, 1500))
  const fontsPromise: Promise<unknown> =
    doc.fonts && typeof doc.fonts.ready?.then === 'function'
      ? doc.fonts.ready.catch(() => undefined)
      : Promise.resolve()

  const imgs = Array.from(doc.images || []).filter((img) => !img.complete)
  const imgsPromise: Promise<unknown> = imgs.length
    ? Promise.all(
        imgs.map(
          (img) =>
            new Promise<void>((res) => {
              img.addEventListener('load', () => res(), { once: true })
              img.addEventListener('error', () => res(), { once: true })
            }),
        ),
      )
    : Promise.resolve()

  const timeout = new Promise<void>((res) => setTimeout(res, cap))
  return Promise.race([Promise.all([fontsPromise, imgsPromise]), timeout]).then(
    () =>
      new Promise<void>((res) => {
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => requestAnimationFrame(() => res()))
        } else {
          setTimeout(res, 16)
        }
      }),
  )
}

function triggerPrint(iframe: HTMLIFrameElement, cleanupDelay: number, title: string, onAfterPrint?: () => void): void {
  let cleaned = false
  let safetyTimer: ReturnType<typeof setTimeout> | null = null
  const prevTitle = document.title

  const cleanup = () => {
    if (cleaned) return
    cleaned = true
    if (safetyTimer) clearTimeout(safetyTimer)
    if (document.title !== prevTitle) document.title = prevTitle
    try {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe)
    } catch {}
    if (activePrintIframe === iframe) activePrintIframe = null
    onAfterPrint?.()
  }

  const win = iframe.contentWindow
  if (win) {
    win.addEventListener(
      'afterprint',
      () => {
        // Defer removal briefly so Chromium's PDF file stream finishes flushing to disk
        setTimeout(cleanup, 1200)
      },
      { once: true },
    )
  }

  // Never tear down the iframe at 1000ms while the user saves PDF; wait up to 3 minutes if afterprint doesn't fire
  safetyTimer = setTimeout(cleanup, Math.max(cleanupDelay, 180000))

  try {
    if (iframe.contentDocument && title) {
      iframe.contentDocument.title = title
    }
    if (title) document.title = title
    win?.focus()
    win?.print()
  } catch {
    cleanup()
    return
  } finally {
    setTimeout(() => {
      if (document.title !== prevTitle) document.title = prevTitle
    }, 800)
  }
}

function fallbackWindowPrint(html: string, title: string, printDelay: number, onAfterPrint?: () => void): void {
  const win = window.open('', '_blank')
  if (!win) { onAfterPrint?.(); return }
  win.document.open()
  win.document.write(html)
  win.document.close()
  win.document.title = title
  waitForDocReady(win.document, Math.max(printDelay, 800)).then(() => {
    try { win.focus(); win.print() } catch {}
    onAfterPrint?.()
  })
}

export function htmlToPdf(html: string, fileName: string, opts: PrintOptions = {}): void {
  const cleanupDelay = opts.cleanupDelay ?? 180000
  const printDelay = opts.printDelay ?? 900
  const title = opts.title ?? fileName
  opts.onBeforePrint?.()

  if (activePrintIframe && activePrintIframe.parentNode) {
    try { activePrintIframe.parentNode.removeChild(activePrintIframe) } catch {}
    activePrintIframe = null
  }

  const iframe = createHiddenIframe(title)
  iframe.style.cssText =
    'position:fixed;left:-9999px;top:0;width:210mm;height:297mm;border:0;opacity:0;pointer-events:none;visibility:visible;'
  activePrintIframe = iframe

  const doc = writeIframeContent(iframe, html)
  if (!doc) {
    try { document.body.removeChild(iframe) } catch {}
    if (activePrintIframe === iframe) activePrintIframe = null
    fallbackWindowPrint(html, title, printDelay, opts.onAfterPrint)
    return
  }

  waitForDocReady(doc, printDelay).then(() => {
    if (activePrintIframe !== iframe) return
    triggerPrint(iframe, cleanupDelay, title, opts.onAfterPrint)
  })
}

export function openHtmlPreview(html: string, title = 'Preview'): Window | null {
  const win = window.open('', '_blank')
  if (!win) return null
  win.document.open()
  win.document.write(html)
  win.document.close()
  win.document.title = title
  return win
}

export function downloadHtml(html: string, fileName: string): void {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName.endsWith('.html') ? fileName : `${fileName}.html`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function isPrintSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.print === 'function'
}

export function getPrintMediaQuery(): MediaQueryList | null {
  try { return window.matchMedia('print') } catch { return null }
}

export function onAfterPrintOnce(cb: () => void): () => void {
  const handler = () => { cb(); window.removeEventListener('afterprint', handler) }
  window.addEventListener('afterprint', handler)
  return () => window.removeEventListener('afterprint', handler)
}

export async function ensureFontsReady(timeoutMs = 3000): Promise<void> {
  const fontsReady = (async () => {
    try {
      const docWithFonts = document as unknown as { fonts?: { ready: Promise<void>; status?: string } }
      if (docWithFonts.fonts?.ready) await docWithFonts.fonts.ready
    } catch {}
  })()
  const timer = new Promise<void>((resolve) => setTimeout(resolve, timeoutMs))
  await Promise.race([fontsReady, timer])
}

export function waitForImages(container: Document | HTMLElement, timeoutMs = 4000): Promise<void> {
  const imgs = Array.from((container instanceof Document ? container : container.ownerDocument ?? document).images ?? [] as unknown as HTMLImageElement[])
  if (!imgs.length) return Promise.resolve()
  return new Promise((resolve) => {
    let remaining = imgs.length
    const done = () => { remaining -= 1; if (remaining <= 0) resolve() }
    const timer = setTimeout(resolve, timeoutMs)
    imgs.forEach((img) => {
      if (img.complete) done()
      else { img.addEventListener('load', done, { once: true }); img.addEventListener('error', done, { once: true }) }
    })
    void timer
  })
}

export function buildIframePrintConfig(html: string, opts: PrintOptions): IframePrintConfig {
  return {
    html,
    title: opts.title ?? opts.fileName ?? 'document',
    printDelay: opts.printDelay ?? 500,
    cleanupDelay: opts.cleanupDelay ?? 1000,
    onBeforePrint: opts.onBeforePrint,
    onAfterPrint: opts.onAfterPrint,
  }
}

export function printHtml(html: string, opts: PrintOptions = {}): void {
  htmlToPdf(html, opts.fileName ?? 'document', opts)
}

export function previewHtml(html: string, title = 'Preview'): void {
  openHtmlPreview(html, title)
}

export const PRINTER_DEFAULTS: Required<Pick<PrintOptions, 'printDelay' | 'cleanupDelay'>> = {
  printDelay: 500,
  cleanupDelay: 1000,
}

export type PrintTarget = 'iframe' | 'window' | 'blob'

export interface PrintJob {
  id: string
  html: string
  fileName: string
  target: PrintTarget
  opts: PrintOptions
}

export function createPrintJob(html: string, fileName: string, opts: PrintOptions = {}): PrintJob {
  return { id: `job_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, html, fileName, target: 'iframe', opts }
}

export function queuePrintJob(job: PrintJob): void {
  htmlToPdf(job.html, job.fileName, job.opts)
}
