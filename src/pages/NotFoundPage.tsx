import { Link, useLocation } from 'react-router-dom'
import { ArrowLeft, Compass } from 'lucide-react'

export function NotFoundPage() {
  const { pathname } = useLocation()
  return (
    <article className="container-content pt-16 md:pt-24 pb-20 text-center">
      <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-primarySoft text-primary mb-5">
        <Compass size={26} />
      </div>
      <h1 className="font-serif text-[44px] leading-tight text-ink">
        走丢了。
      </h1>
      <p className="mt-3 text-[15px] text-ink2 max-w-md mx-auto">
        路径 <code className="font-mono text-[13px] bg-lineSoft px-1.5 py-0.5 rounded">{pathname}</code>{' '}
        不存在。可能 slug 写错，或者项目还没被注册。
      </p>
      <div className="mt-6 flex justify-center gap-3">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-primary text-white text-[14px] no-underline hover:bg-primary/90 transition-colors"
        >
          <ArrowLeft size={14} /> 回到首页
        </Link>
        <Link
          to="/inbox"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-line text-ink2 text-[14px] no-underline hover:border-primary hover:text-primary transition-colors"
        >
          看待整合清单
        </Link>
      </div>
    </article>
  )
}
