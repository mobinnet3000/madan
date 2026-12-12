import { useState } from 'react'
import { motion } from 'framer-motion'
import { LogIn, User, Lock, AlertCircle, Eye, EyeOff, HelpCircle } from 'lucide-react'
import { useAuth } from '../../store/AuthContext'
import { useToast } from '../ui/Toast'
import { ThemeToggle } from '../ui/Theme'
import MadanTrapezoidLogo from './MadanTrapezoidLogo'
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
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-topo">
      {/* نوار کهربایی بالای صفحه ورود با لوگوی ذوزنقه‌ای هماهنگ با سیستم */}
      <header
        className="relative z-20"
        style={{
          background: 'linear-gradient(90deg, #f59e0b 0%, #efa73f 50%, #f59e0b 100%)',
          filter: 'drop-shadow(0 6px 12px rgba(15, 24, 33, 0.22))',
        }}
      >
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6">
          <div className="hidden sm:flex items-center gap-2 text-xs font-black text-[#0f1821]">
            <span>{PLATFORM_TITLE}</span>
          </div>
          <MadanTrapezoidLogo asLink={false} className="mx-auto sm:mx-0" />
          <div className="flex items-center gap-2">
            <div className="rounded-xl bg-white/80 p-0.5 shadow-xs dark:bg-slate-900/80">
              <ThemeToggle />
            </div>
          </div>
        </div>
      </header>

      <div className="flex flex-1 items-center justify-center p-4 pt-10">
        <motion.div
          initial={{ opacity: 0, y: 14, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.3, ease: 'easeOut' }}
          className="relative z-10 w-full max-w-[430px]"
        >
          <div className="card-glass overflow-hidden rounded-3xl shadow-2xl">
            <div className="p-7 sm:p-8">
              {/* عنوان و معرفی سامانه */}
              <div className="mb-6 flex flex-col items-center text-center border-b-2 border-[#0f1821]/10 pb-5 dark:border-slate-700/80">
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-black tracking-tight text-[#c92127] sm:text-3xl">
                    {BRAND_NAME_FA}
                  </h1>
                  <span
                    dir="ltr"
                    className="rounded-lg bg-[#fae8ce] px-2.5 py-0.5 text-[11px] font-black tracking-widest text-[#935a1a] dark:bg-amber-950/50 dark:text-[#efa73f]"
                  >
                    {BRAND_NAME_EN}
                  </span>
                </div>
                <p className="mt-1.5 text-sm font-extrabold text-[#0f1821] dark:text-slate-200">
                  ورود به حساب کاربری
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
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
                  <label htmlFor="login-username" className="label">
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
                    <label htmlFor="login-password" className="label !mb-0">
                      رمز عبور
                    </label>
                    {capsLockOn && (
                      <span className="text-[11px] font-bold text-[#c92127] dark:text-amber-400">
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
                      className="absolute left-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-[#fae8ce]/60 hover:text-[#0f1821] dark:hover:bg-slate-800 dark:hover:text-slate-200"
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
                    className="btn-primary !h-11 w-full !text-sm font-black tracking-wide shadow-brand-glow"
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

              <div className="surface-warm mt-6 space-y-2 p-3 text-[11px] text-slate-600 dark:text-slate-400">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#0f1821] dark:text-slate-300">{PLATFORM_TITLE}</span>
                  <button
                    type="button"
                    onClick={() => notify('جهت دریافت دسترسی یا بازیابی رمز با مدیر سیستم تماس بگیرید.', 'info')}
                    className="inline-flex items-center gap-1 font-bold text-[#c92127] transition hover:opacity-80 dark:text-[#efa73f] cursor-pointer"
                  >
                    <HelpCircle className="h-3.5 w-3.5" />
                    <span>راهنما و پشتیبانی</span>
                  </button>
                </div>
                <div className="text-center text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                  {COPYRIGHT_TEXT}
                </div>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  )
}
