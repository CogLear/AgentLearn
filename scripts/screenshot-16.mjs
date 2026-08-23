// 一次性：放大第 16 章 8 张图，验证 5 色编码
import puppeteer from 'puppeteer-core'

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
})

const targets = [
  { h2: '16.1', file: '16-isomorphism-deep.png' },
  { h2: '16.2', file: '16-core-loop.png' },
  { h2: '16.3', file: '16-tool-abstract.png' },
  { h2: '16.4', file: '16-persistence.png' },
  { h2: '16.5', file: '16-mcp.png' },
  { h2: '16.6', file: '16-rpc.png' },
  { h2: '16.7', file: '16-tui.png' },
  { h2: '16.8', file: '16-config.png' },
]

try {
  for (const t of targets) {
    const page = await browser.newPage()
    await page.setViewport({ width: 1920, height: 1200 })
    await page.goto('http://localhost:9876/project/agent-system-patterns-main/16-isomorphism-deep', {
      waitUntil: 'networkidle0',
      timeout: 30000,
    })
    await new Promise((r) => setTimeout(r, 1500))
    const handle = await page.evaluateHandle((h2Text) => {
      const h2s = [...document.querySelectorAll('h2')]
      const target = h2s.find((h) => h.textContent && h.textContent.includes(h2Text))
      if (!target) return null
      let n = target.parentElement
      while (n) {
        const svgEl = n.querySelector('svg')
        if (svgEl) return svgEl
        n = n.nextElementSibling
      }
      return null
    }, t.h2)
    const el = handle.asElement()
    if (!el) {
      console.log('No svg for', t.h2)
      await page.close()
      continue
    }
    await page.evaluate((h2Text) => {
      const h2s = [...document.querySelectorAll('h2')]
      const target = h2s.find((h) => h.textContent && h.textContent.includes(h2Text))
      let n = target.parentElement
      while (n) {
        const svgEl = n.querySelector('svg')
        if (svgEl) {
          svgEl.style.maxWidth = '1600px'
          svgEl.style.width = '1600px'
          svgEl.style.height = 'auto'
          return
        }
        n = n.nextElementSibling
      }
    }, t.h2)
    await new Promise((r) => setTimeout(r, 500))
    const newHandle = await page.evaluateHandle((h2Text) => {
      const h2s = [...document.querySelectorAll('h2')]
      const target = h2s.find((h) => h.textContent && h.textContent.includes(h2Text))
      let n = target.parentElement
      while (n) {
        const svgEl = n.querySelector('svg')
        if (svgEl) return svgEl
        n = n.nextElementSibling
      }
      return null
    }, t.h2)
    const el2 = newHandle.asElement()
    if (el2) {
      await el2.scrollIntoView()
      await new Promise((r) => setTimeout(r, 500))
      await el2.screenshot({
        path: `D:\\Desktop\\学习开发\\AgentLearn\\scripts\\screenshot-${t.file}`,
      })
      console.log('OK', t.h2, '→', t.file)
    }
    await page.close()
  }
} finally {
  await browser.close()
}
