// 一次性：放大平台总览的 1 张 mermaid 图，验证 5 色编码
import puppeteer from 'puppeteer-core'

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
})

try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1920, height: 1200 })
  await page.goto('http://localhost:9876/project/platform', {
    waitUntil: 'networkidle0',
    timeout: 30000,
  })
  await new Promise((r) => setTimeout(r, 1500))
  const handle = await page.evaluateHandle(() => {
    const h2s = [...document.querySelectorAll('h2')]
    const target = h2s.find((h) => h.textContent && h.textContent.includes('摘要'))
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
    await page.evaluate(() => {
      const h2s = [...document.querySelectorAll('h2')]
      const target = h2s.find((h) => h.textContent && h.textContent.includes('摘要'))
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
    })
    await new Promise((r) => setTimeout(r, 500))
    const newHandle = await page.evaluateHandle(() => {
      const h2s = [...document.querySelectorAll('h2')]
      const target = h2s.find((h) => h.textContent && h.textContent.includes('摘要'))
      let n = target.parentElement
      while (n) {
        const svgEl = n.querySelector('svg')
        if (svgEl) return svgEl
        n = n.nextElementSibling
      }
      return null
    })
    const el2 = newHandle.asElement()
    if (el2) {
      await el2.scrollIntoView()
      await new Promise((r) => setTimeout(r, 500))
      await el2.screenshot({
        path: 'D:\\Desktop\\学习开发\\AgentLearn\\scripts\\screenshot-platform-summary.png',
      })
      console.log('OK platform summary screenshot saved')
    }
  }
} finally {
  await browser.close()
}
