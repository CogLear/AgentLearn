import type { MermaidConfig } from 'mermaid'

export type MermaidThemeMode = 'light' | 'dark'

/**
 * 读取 CSS 变量，SSR / 初次 fallback 时返回默认值。
 * 站点色变更后再次调用本函数即生效。
 */
function readVar(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback
  const v = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim()
  return v || fallback
}

/**
 * 生成 Mermaid 配置，主题与站色完全一致：
 * - 节点白底 + 墨蓝细边 + ink 文字
 * - 边 muted 灰
 * - subgraph 虚线浅灰
 * - 字体 Outfit + 系统中文字体
 *
 * dark 模式下不需分支处理：data-theme 切换后 CSS 变量自动变化，
 * 下次调用本函数读到的就是暗色值。
 */
export function getMermaidConfig(_mode: MermaidThemeMode): MermaidConfig {
  const ink = readVar('--ink', '#14171e')
  const ink2 = readVar('--ink-2', '#3a4256')
  const muted = readVar('--muted', '#7c7a72')
  const primary = readVar('--primary', '#1f3a5f')
  const line = readVar('--line', '#e9e3d6')
  const surface = readVar('--surface', '#ffffff')
  const bg = readVar('--bg', '#f7f5f0')

  // MermaidConfig 的 themeCSS / panZoom 不在公开类型里，整体用 any 透传
  return {
    startOnLoad: false,
    securityLevel: 'loose',
    theme: 'base',
    // 启用平移 / 缩放：滚轮缩放、拖拽平移、双击复位
    panZoom: true,
    fontFamily:
      'Outfit, "PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif',
    themeVariables: {
      // 节点：白底 + 墨蓝细边 + ink 文字
      primaryColor: surface,
      primaryBorderColor: primary,
      primaryTextColor: ink,

      // subgraph / 注释块：极浅 bg 着色
      secondaryColor: bg,
      secondaryBorderColor: line,
      secondaryTextColor: ink2,

      // 图表底色
      tertiaryColor: bg,

      // 边
      lineColor: muted,

      fontFamily:
        'Outfit, "PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif',
      fontSize: '13px',
    },
    flowchart: {
      htmlLabels: true,
      curve: 'basis',
      nodeSpacing: 36,
      rankSpacing: 44,
      padding: 12,
      useMaxWidth: true,
    },
    sequence: {
      diagramMarginX: 16,
      diagramMarginY: 12,
      actorMargin: 60,
      boxMargin: 8,
      boxTextMargin: 4,
      noteMargin: 10,
      messageMargin: 32,
      mirrorActors: true,
      bottomMarginAdj: 1,
      useMaxWidth: true,
    },
    themeCSS: `
      .node rect, .node polygon, .node ellipse, .node circle, .node path {
        stroke-width: 1px !important;
        rx: 8px; ry: 8px;
      }
      .edgePath path { stroke-width: 1px !important; }
      .label { font-family: Outfit, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif !important; }
      .edgeLabel { background: ${bg} !important; }
      .edgeLabel rect { fill: ${bg} !important; }
      .cluster rect {
        stroke: ${line} !important;
        stroke-width: 1px !important;
        stroke-dasharray: 4 3;
        fill: ${bg} !important;
        rx: 10px; ry: 10px;
      }
    `,
  } as unknown as MermaidConfig
}
