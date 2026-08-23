// 一次性：截 12-17 + overview 共 8 张图
import puppeteer from 'puppeteer-core'

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
})

const targets = [
  { url: 'http://localhost:9876/project/pi-main/12-pi-tui——自研的差分渲染器', h2: '差分渲染管线', out: 'D:\\Desktop\\学习开发\\AgentLearn\\scripts\\screenshot-12-pi-tui.png' },
  { url: 'http://localhost:9876/project/pi-main/13-输入、键位与编辑器', h2: '7 层流水线', out: 'D:\\Desktop\\学习开发\\AgentLearn\\scripts\\screenshot-13-input.png' },
  { url: 'http://localhost:9876/project/pi-main/14-扩展系统——扩展最小化核心', h2: '4 组注册面', out: 'D:\\Desktop\\学习开发\\AgentLearn\\scripts\\screenshot-14-ext.png' },
  { url: 'http://localhost:9876/project/pi-main/15-远程控制——守护进程、RPC 与协议', h2: '两套远程架构对比', out: 'D:\\Desktop\\学习开发\\AgentLearn\\scripts\\screenshot-15-remote.png' },
  { url: 'http://localhost:9876/project/pi-main/16-行为评估——pi-evals', h2: 'pi-evals', out: 'D:\\Desktop\\学习开发\\AgentLearn\\scripts\\screenshot-16-evals.png' },
  { url: 'http://localhost:9876/project/pi-main/17-结语——最小化赌注', h2: '6 个最小化赌注', out: 'D:\\Desktop\\学习开发\\AgentLearn\\scripts\\screenshot-17-bets.png' },
  { url: 'http://localhost:9876/project/pi-main/overview', h2: 'Pi Agent 全景地图', out: 'D:\\Desktop\\学习开发\\AgentLearn\\scripts\\screenshot-overview.png' },
]

try {
  for (const t of targets) {
    const page = await browser.newPage()
    await page.setViewport({ width: 1920, height: 1200 })
    await page.goto(t.url, { waitUntil: 'networkidle0', timeout: 30000 })
    await new Promise((r) => setTimeout(r, 1500))
    const ok = await page.evaluate((h2Text) => {
      const h2s = [...document.querySelectorAll('h2')]
      const target = h2s.find((h) => h.textContent && h.textContent.includes(h2Text))
      if (!target) return false
      let n = target.parentElement
      while (n) {
        const svgEl = n.querySelector('svg')
        if (svgEl) {
          svgEl.style.maxWidth = '1600px'
          svgEl.style.width = '1600px'
          svgEl.style.height = 'auto'
          return true
        }
        n = n.nextElementSibling
      }
      return false
    }, t.h2)
    if (!ok) {
      console.log('No svg for', t.h2)
      await page.close()
      continue
    }
    await new Promise((r) => setTimeout(r, 500))
    const handle = await page.evaluateHandle((h2Text) => {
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
    const el = handle.asElement()
    if (el) {
      await el.scrollIntoView()
      await new Promise((r) => setTimeout(r, 500))
      await el.screenshot({ path: t.out })
      console.log('OK', t.out)
    }
    await page.close()
  }
} finally {
  await browser.close()
}
