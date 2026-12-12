// ردیابی سراسری درخواست‌های فعال به پایگاه داده / بک‌اند برای نمایش ویجت لودینگ معدنی
type Listener = (state: { active: number; visible: boolean }) => void

let pending = 0
let visible = false
let showTimer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<Listener>()

function emit() {
  const snap = { active: pending, visible }
  listeners.forEach((fn) => fn(snap))
}

export function beginDbRequest() {
  pending += 1
  if (!visible && !showTimer) {
    // نمایش فقط برای درخواست‌های واقعیِ طولانی‌تر از ۳۲۰ms بدون قفل کردن صفحه
    showTimer = setTimeout(() => {
      showTimer = null
      if (pending > 0) {
        visible = true
        emit()
      }
    }, 320)
  } else {
    emit()
  }
}

export function endDbRequest() {
  pending = Math.max(0, pending - 1)
  if (pending === 0) {
    if (showTimer) {
      clearTimeout(showTimer)
      showTimer = null
    }
    if (visible) {
      visible = false
    }
  }
  emit()
}

export function subscribeDbLoading(fn: Listener): () => void {
  listeners.add(fn)
  fn({ active: pending, visible })
  return () => {
    listeners.delete(fn)
  }
}
