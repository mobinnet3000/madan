const DIGIT_NORM: Record<string, string> = {
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  'ي': 'ی', 'ى': 'ی', 'ئ': 'ی', 'ك': 'ک', 'ة': 'ه', 'ۀ': 'ه',
  'أ': 'ا', 'إ': 'ا', 'آ': 'ا',
}

export function normSearchText(s: string): string {
  return s.replace(/[۰-۹٠-٩يىئكاةۀأإآ]/g, (c) => DIGIT_NORM[c] ?? c).toLowerCase()
}

export default function HighlightText({ text, query }: { text?: string | null; query?: string | null }) {
  const txt = text == null ? '' : String(text)
  const q = String(query ?? '').trim()
  if (!q || !txt) return <>{txt}</>
  const tokens = q
    .split(/\s+/)
    .map((t) => {
      const idx = t.indexOf(':')
      const clean = idx > 0 ? t.slice(idx + 1) : t
      return clean.replace(/^["']|["']$/g, '')
    })
    .filter((t) => t.length >= 1 && !/^[><=]/.test(t) && !t.includes('..'))
  if (!tokens.length) return <>{text}</>

  const normText = normSearchText(txt)
  let bestStart = -1
  let bestLen = 0
  for (const tok of tokens) {
    const nt = normSearchText(tok)
    if (!nt) continue
    const pos = normText.indexOf(nt)
    if (pos >= 0 && (bestStart < 0 || pos < bestStart)) {
      bestStart = pos
      bestLen = tok.length
    }
  }
  if (bestStart < 0) return <>{txt}</>
  return (
    <>
      {txt.slice(0, bestStart)}
      <mark className="rounded bg-amber-200/80 px-0.5 text-ink-900 dark:bg-amber-500/40 dark:text-white">
        {txt.slice(bestStart, bestStart + bestLen)}
      </mark>
      {txt.slice(bestStart + bestLen)}
    </>
  )
}
