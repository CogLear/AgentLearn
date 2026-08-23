// 一次性：滚动到 03-tools 章节的 3.7 节，截图确认表格修复效果
import puppeteer from 'puppeteer-core'

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
})

try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1280, height: 900 })
  await page.goto('http://localhost:9876/project/agent-system-patterns-main/03-tools', {
    waitUntil: 'networkidle0',
    timeout: 30000,
  })
  // 找到 3.7 节的 H3，scrollIntoView
  await page.evaluate(() => {
    const h3s = [...document.querySelectorAll('h3')]
    const target = h3s.find((h) => h.textContent && h.textContent.startsWith('3.7'))
    if (target) target.scrollIntoView({ block: 'start' })
  })
  await new Promise((r) => setTimeout(r, 500))
  await page.screenshot({
    path: 'D:\\Desktop\\学习开发\\AgentLearn\\scripts\\screenshot-3-7.png',
    fullPage: false,
  })
  console.log('OK screenshot saved')
} finally {
  await browser.close()
}
