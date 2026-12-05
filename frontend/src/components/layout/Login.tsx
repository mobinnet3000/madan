import { useState } from 'react'
import { motion } from 'framer-motion'
import { LogIn, User, Lock, AlertCircle, Eye, EyeOff, HelpCircle } from 'lucide-react'
import { useAuth } from '../../store/AuthContext'
import { useToast } from '../ui/Toast'
import { BRAND_NAME_EN, BRAND_NAME_FA, COMPANY_FULL_NAME, COPYRIGHT_TEXT, PLATFORM_TITLE } from '../../constants'

export default function Login() {
  const { login } = useAuth()
  const { notify } = useToast()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [capsLockOn, setCapsLockOn] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!username.trim() || !password) {
      setError('لطفاً نام کاربری و رمز عبور را وارد کنید.')
      return
    }
    setError(null)
    setLoading(true)
    try {
      const u = await login(username.trim(), password)
      notify(`خوش‌آمدید ${u.first_name || u.username}`)
    } catch (err: any) {
      setError(err.message || 'نام کاربری یا کلمه عبور نادرست است')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-grid p-4">
      {/* هاله نوری ملایم سازمانی */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'radial-gradient(circle at 18% 18%, rgba(239, 167, 63, 0.14) 0%, transparent 42%), radial-gradient(circle at 82% 82%, rgba(15, 24, 33, 0.08) 0%, transparent 45%)',
        }}
      />

      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.3, ease: 'easeOut' }}
        className="relative z-10 w-full max-w-[420px]"
      >
        <div className="overflow-hidden rounded-3xl border border-[#e4ddd2] bg-white/95 shadow-2xl backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/95">
          {/* نوار تزئینی طلایی بالای کارت */}
          <div className="h-1.5 w-full bg-gradient-to-l from-[#efa73f] via-[#f5b452] to-[#c92127]" />

          <div className="p-7 sm:p-8">
            {/* لوگو و عنوان معدنکو */}
            <div className="mb-7 flex flex-col items-center text-center">
              <motion.div
                initial={{ scale: 0.9 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 220, damping: 16 }}
                className="mb-4 flex h-20 w-44 items-center justify-center overflow-hidden rounded-2xl border border-[#e4ddd2] bg-white px-4 py-2 shadow-md dark:border-slate-700"
              >
                <img
                  src="/madanco-logo.png"
                  alt="لوگوی معدنکو | MADANCO"
                  className="h-16 w-full scale-125 object-contain"
                />
              </motion.div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-black tracking-tight text-ink-900 dark:text-white">
                  {BRAND_NAME_FA}
                </h1>
                <span
                  dir="ltr"
                  className="rounded-lg bg-[#efa73f]/20 px-2 py-0.5 text-[11px] font-black tracking-widest text-[#b56c0d] dark:text-[#f5b452]"
                >
                  {BRAND_NAME_EN}
                </span>
              </div>
              <p className="mt-1.5 text-xs font-bold text-ink-700 dark:text-slate-300">
                {PLATFORM_TITLE}
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-ink-500 dark:text-slate-400">
                {COMPANY_FULL_NAME}
              </p>
            </div>

            {error && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                className="mb-5 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />
                <span>{error}</span>
              </motion.div>
            )}

            <form onSubmit={submit} className="space-y-4">
              <div>
                <label htmlFor="login-username" className="mb-1.5 block text-xs font-bold text-ink-800 dark:text-slate-300">
                  نام کاربری
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="login-username"
                    type="text"
                    autoComplete="username"
                    dir="ltr"
                    className="input !h-11 !pr-10 !pl-3.5 text-left text-sm font-medium placeholder:text-right"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="نام کاربری (مثلاً admin)"
                    autoFocus
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label htmlFor="login-password" className="text-xs font-bold text-ink-800 dark:text-slate-300">
                    رمز عبور
                  </label>
                  {capsLockOn && (
                    <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                      کلید CapsLock روشن است
                    </span>
                  )}
                </div>
                <div className="relative">
                  <Lock className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    dir="ltr"
                    className="input !h-11 !pr-10 !pl-10 text-left text-sm font-medium placeholder:text-right"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyUp={(e) => setCapsLockOn(Boolean(e.getModifierState?.('CapsLock')))}
                    placeholder="رمز عبور خود را وارد کنید"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute left-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-ink-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    aria-label={showPassword ? 'مخفی کردن رمز عبور' : 'نمایش رمز عبور'}
                    title={showPassword ? 'مخفی کردن رمز عبور' : 'نمایش رمز عبور'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  className="btn-primary !h-11 w-full !text-sm font-extrabold tracking-wide shadow-brand-glow"
                  disabled={loading}
                >
                  {loading ? (
                    <span className="flex items-center justify-center gap-2">
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#0f1821] border-t-transparent" />
                      <span>در حال اعتبارسنجی...</span>
                    </span>
                  ) : (
                    <span className="flex items-center justify-center gap-2">
                      <LogIn className="h-4 w-4 text-[#0f1821]" />
                      <span>ورود به سامانه</span>
                    </span>
                  )}
                </button>
              </div>
            </form>

            <div className="mt-6 space-y-2 border-t border-ink-100 pt-4 text-[11px] text-ink-400 dark:border-slate-800 dark:text-slate-500">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-ink-600 dark:text-slate-300">{PLATFORM_TITLE}</span>
                <button
                  type="button"
                  onClick={() => notify('جهت دریافت دسترسی یا بازیابی رمز با مدیر سیستم تماس بگیرید.', 'info')}
                  className="inline-flex items-center gap-1 font-semibold text-ink-500 transition hover:text-brand-600 dark:text-slate-400 dark:hover:text-brand-400"
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                  <span>راهنما و پشتیبانی</span>
                </button>
              </div>
              <div className="text-center text-[10px] leading-relaxed text-ink-400 dark:text-slate-500">
                {COPYRIGHT_TEXT}
              </div>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  )
}
