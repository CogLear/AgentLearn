// 一次性：截第 3 章图的整页渲染（fullPage），验证整体结构
import puppeteer from 'puppeteer-core'

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
})

try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1280, height: 900 })
  await page.goto('http://localhost:9876/project/pi-main/03-Agent 循环——两层嵌套的状态机', {
    waitUntil: 'networkidle0',
    timeout: 30000,
  })
  // 等 mermaid 渲染完成
  await new Promise((r) => setTimeout(r, 1500))
  // 直接截整个 SVG 元素
  const handle = await page.evaluateHandle(() => {
    const h2s = [...document.querySelectorAll('h2')]
    const target = h2s.find((h) => h.textContent && h.textContent.includes('两层嵌套循环'))
    if (!target) return null
    let n = target.parentElement
    while (n) {
      const svgEl = n.querySelector('svg')
      if (svgEl) return svgEl
      n = n.nextElementSibling
    }
    return null
  })
  const el = handle.asElement()
  if (!el) {
    console.log('No svg found')
  } else {
    await el.scrollIntoView()
    await new Promise((r) => setTimeout(r, 500))
    await el.screenshot({
      path: 'D:\\Desktop\\学习开发\\AgentLearn\\scripts\\screenshot-03-svg.png',
    })
    console.log('OK svg-only screenshot saved')
  }
} finally {
  await browser.close()
}
