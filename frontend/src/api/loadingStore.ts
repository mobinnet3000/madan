// ردیابی سراسری درخواست‌های فعال به پایگاه داده / بک‌اند برای نمایش ویجت لودینگ معدنی
type Listener = (state: { active: number; visible: boolean }) => void

let pending = 0
let visible = false
let showTimer: ReturnType<typeof setTimeout> | null = null
let hideTimer: ReturnType<typeof setTimeout> | null = null
let shownAt = 0
const listeners = new Set<Listener>()

function emit() {
  const snap = { active: pending, visible }
  listeners.forEach((fn) => fn(snap))
}

export function beginDbRequest() {
  pending += 1
  if (hideTimer) {
    clearTimeout(hideTimer)
    hideTimer = null
  }
  if (!visible && !showTimer) {
    showTimer = setTimeout(() => {
      showTimer = null
      if (pending > 0) {
        visible = true
        shownAt = Date.now()
        emit()
      }
    }, 150)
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
    if (visible && !hideTimer) {
      const elapsed = Date.now() - shownAt
      const remaining = Math.max(0, 360 - elapsed)
      hideTimer = setTimeout(() => {
        hideTimer = null
        if (pending === 0) {
          visible = false
          emit()
        }
      }, remaining)
    } else {
      emit()
    }
  } else {
    emit()
  }
}

export function subscribeDbLoading(fn: Listener): () => void {
  listeners.add(fn)
  fn({ active: pending, visible })
  return () => {
    listeners.delete(fn)
  }
}
