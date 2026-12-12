import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { classNames } from '../../utils'
import { BRAND_NAME_FA } from '../../constants'

export default function MadanTrapezoidLogo({
  className = '',
  asLink = true,
}: {
  className?: string
  asLink?: boolean
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [sampledBg, setSampledBg] = useState<string | null>(null)

  const syncVideoBg = () => {
    const v = videoRef.current
    if (!v || v.videoWidth === 0 || v.videoHeight === 0) return
    try {
      const canvas = document.createElement('canvas')
      canvas.width = 32
      canvas.height = 4
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.drawImage(v, 0, 0, 32, 4)
      const [rL, gL, bL, aL] = ctx.getImageData(1, 2, 1, 1).data
      const [rR, gR, bR, aR] = ctx.getImageData(30, 2, 1, 1).data
      if (aL > 200 && aR > 200) {
        setSampledBg(
          `linear-gradient(90deg, rgb(${rL}, ${gL}, ${bL}) 0%, rgb(${rR}, ${gR}, ${bR}) 100%)`,
        )
      }
    } catch {
      // ignore canvas errors
    }
  }

  const inner = (
    <div
      className="flex h-[76px] w-60 items-center justify-center overflow-hidden px-6 pb-2 pt-1 bg-[#f5f2eb] dark:bg-slate-900"
      style={{
        clipPath: 'polygon(0 0, 100% 0, 83% 100%, 17% 100%)',
        background: sampledBg ?? undefined,
      }}
    >
      <video
        ref={videoRef}
        src="/logo-motion-header.webm"
        autoPlay
        loop
        muted
        playsInline
        onLoadedData={syncVideoBg}
        onPlay={syncVideoBg}
        aria-label="معدنکو | MADANCO"
        className="h-full w-full object-contain"
      />
    </div>
  )

  if (!asLink) {
    return (
      <div className={classNames('relative z-20 flex shrink-0 items-center justify-center self-start', className)}>
        {inner}
      </div>
    )
  }

  return (
    <Link
      to="/"
      title={`${BRAND_NAME_FA} — صفحه اصلی`}
      className={classNames(
        'group relative z-20 flex shrink-0 items-center justify-center self-start transition-transform hover:scale-[1.02]',
        className,
      )}
    >
      {inner}
    </Link>
  )
}
