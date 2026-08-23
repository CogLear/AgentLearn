// 一次性：滚动到 pi-main 第 3 章「两层嵌套循环（v0.84.2）」图，截图确认渲染
import puppeteer from 'puppeteer-core'

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
})

try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1280, height: 1400 })
  await page.goto('http://localhost:9876/project/pi-main/03-Agent 循环——两层嵌套的状态机', {
    waitUntil: 'networkidle0',
    timeout: 30000,
  })
  // 找「两层嵌套循环（v0.84.2）」H2，scrollIntoView
  await page.evaluate(() => {
    const h2s = [...document.querySelectorAll('h2')]
    const target = h2s.find((h) => h.textContent && h.textContent.includes('两层嵌套循环'))
    if (target) target.scrollIntoView({ block: 'start' })
  })
  await new Promise((r) => setTimeout(r, 800))
  await page.screenshot({
    path: 'D:\\Desktop\\学习开发\\AgentLearn\\scripts\\screenshot-03-loop.png',
    fullPage: false,
  })
  console.log('OK screenshot saved -> scripts/screenshot-03-loop.png')
} finally {
  await browser.close()
}
