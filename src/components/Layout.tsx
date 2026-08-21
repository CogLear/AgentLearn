import { useEffect } from 'react'
import { Outlet } from 'react-router-dom'
import { Topbar } from './Topbar'
import { Footer } from './Footer'
import { useTheme } from '@/contexts/ThemeContext'

export function Layout() {
  const { isSwitching } = useTheme()

  // 同步遮罩状态到 body class（CSS 在 index.css 里实现）
  useEffect(() => {
    document.body.classList.toggle('theme-switching', isSwitching)
    return () => {
      // 路由切换 / 卸载时兜底清理
      document.body.classList.remove('theme-switching')
    }
  }, [isSwitching])

  return (
    <div className="min-h-screen flex flex-col">
      <Topbar />
      <main className="flex-1">
        <Outlet />
      </main>
      <Footer />
    </div>
  )
}
