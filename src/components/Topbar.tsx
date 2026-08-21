import { Link, useParams } from 'react-router-dom'
import { useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import { projects } from '@/data/projects'
import { useTheme } from '@/contexts/ThemeContext'

// 站点 logo：永远指向"第一个章节"。章节按 order 升序，order 最小的就是入口。
const firstProject = [...projects].sort((a, b) => a.order - b.order)[0]
const firstHref = firstProject ? `/project/${firstProject.slug}` : '/'

// 全站章节（按 order 升序），作为横向切换器
const chapters = [...projects].sort((a, b) => a.order - b.order)

function ThemeToggle() {
  const { theme, toggleTheme } = useTheme()
  const isDark = theme === 'dark'
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? '切换到亮色主题' : '切换到暗色主题'}
      title={isDark ? '切换到亮色主题' : '切换到暗色主题'}
      className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-line text-ink2 hover:text-primary hover:border-primary/40 hover:bg-primarySoft/60 transition-colors flex-shrink-0"
    >
      {isDark ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  )
}

export function Topbar() {
  const [open, setOpen] = useState(false)
  const { slug = '' } = useParams<{ slug: string }>()

  return (
    <header
      className="sticky top-0 z-20 backdrop-blur-md border-b-2 border-line transition-colors"
      style={{
        background: 'var(--topbar-bg)',
        borderColor: 'var(--topbar-border)',
      }}
    >
      <div className="container-content flex items-center justify-between gap-4 h-16">
        <Link
          to={firstHref}
          className="flex items-center gap-2 no-underline flex-shrink-0"
          onClick={() => setOpen(false)}
        >
          <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-primary text-bg font-serif text-[15px] leading-none">
            A
          </span>
          <span className="font-serif text-[18px] tracking-tight">
            AgentLearn
          </span>
        </Link>

        {/* 桌面端横向 agent 切换器 */}
        <nav
          aria-label="agent 切换"
          className="hidden md:flex items-center gap-2 min-w-0 overflow-x-auto"
        >
          {chapters.map((c) => {
            const isActive = c.slug === slug
            return (
              <Link
                key={c.slug}
                to={`/project/${c.slug}`}
                className={[
                  'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[13.5px] no-underline whitespace-nowrap transition-colors',
                  isActive
                    ? 'bg-primary text-white'
                    : 'text-ink2 hover:bg-primarySoft hover:text-primary',
                ].join(' ')}
              >
                <span className="text-[11px] text-muted font-mono">
                  {String(c.order).padStart(2, '0')}
                </span>
                <span>{c.name}</span>
              </Link>
            )
          })}
        </nav>

        <div className="flex items-center gap-2 flex-shrink-0">
          <ThemeToggle />
          <button
            className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-line text-ink2"
            aria-label="toggle menu"
            onClick={() => setOpen((v) => !v)}
          >
            <span className="sr-only">menu</span>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
              <path
                d="M4 7h16M4 12h16M4 17h16"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </div>

      {open && (
        <div
          className="md:hidden border-t backdrop-blur"
          style={{ background: 'var(--topbar-bg)', borderColor: 'var(--topbar-border)' }}
        >
          <div className="container-content py-2 flex flex-col gap-1">
            {chapters.map((c) => {
              const isActive = c.slug === slug
              return (
                <Link
                  key={c.slug}
                  to={`/project/${c.slug}`}
                  onClick={() => setOpen(false)}
                  className={[
                    'flex items-center gap-2 px-2 py-2 rounded-md text-[14px] no-underline',
                    isActive
                      ? 'text-primary bg-primarySoft'
                      : 'text-ink2 hover:bg-primarySoft',
                  ].join(' ')}
                >
                  <span className="text-[11px] text-muted font-mono">
                    {String(c.order).padStart(2, '0')}
                  </span>
                  <span>{c.name}</span>
                </Link>
              )
            })}
          </div>
        </div>
      )}
    </header>
  )
}
