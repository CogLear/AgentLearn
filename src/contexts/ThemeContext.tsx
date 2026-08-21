import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'

export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'agentlearn-theme'
/** 主题切换遮罩时长，覆盖 Mermaid/shiki 异步 re-render 期间 */
const SWITCH_OVERLAY_MS = 800

interface ThemeContextValue {
  theme: Theme
  setTheme: (t: Theme) => void
  toggleTheme: () => void
  /** true 表示正在切换中（遮罩显示中） */
  isSwitching: boolean
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  setTheme: () => {},
  toggleTheme: () => {},
  isSwitching: false,
})

function readInitialTheme(): Theme {
  if (typeof document === 'undefined') return 'light'
  const attr = document.documentElement.dataset.theme
  if (attr === 'light' || attr === 'dark') return attr
  return 'light'
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  // 初始值从内联 FOUC script 写入的 data-theme 读，避免再闪一次
  const [theme, setThemeState] = useState<Theme>(readInitialTheme)
  const [isSwitching, setIsSwitching] = useState(false)
  const switchTimerRef = useRef<number | undefined>(undefined)

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem(STORAGE_KEY, theme)
    } catch (e) {
      // localStorage 不可用时静默失败
    }
  }, [theme])

  // 卸载 / 路由切换时清理 timer
  useEffect(
    () => () => {
      if (switchTimerRef.current !== undefined) {
        clearTimeout(switchTimerRef.current)
      }
    },
    [],
  )

  const setTheme = useCallback((t: Theme) => setThemeState(t), [])

  const toggleTheme = useCallback(() => {
    if (switchTimerRef.current !== undefined) {
      clearTimeout(switchTimerRef.current)
    }
    setIsSwitching(true)
    setThemeState((t) => (t === 'light' ? 'dark' : 'light'))
    // 250ms 后摘除遮罩。期间 CSS 变量已切 + async 组件完成 re-render
    switchTimerRef.current = window.setTimeout(() => {
      setIsSwitching(false)
      switchTimerRef.current = undefined
    }, SWITCH_OVERLAY_MS)
  }, [])

  return (
    <ThemeContext.Provider
      value={{ theme, setTheme, toggleTheme, isSwitching }}
    >
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext)
}
