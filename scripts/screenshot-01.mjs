// 一次性：滚动到 claude-code-annotated-main/01-全局架构总览，截图验证重画效果
import puppeteer from 'puppeteer-core'

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
})

try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1280, height: 900 })
  await page.goto(
    'http://localhost:9876/project/claude-code-annotated-main/01-全局架构总览',
    { waitUntil: 'networkidle0', timeout: 30000 },
  )
  // 滚到 1.1 整体架构图
  await page.evaluate(() => {
    const h2s = [...document.querySelectorAll('h2')]
    const target = h2s.find((h) => h.textContent && h.textContent.includes('1.1'))
    if (target) target.scrollIntoView({ block: 'start' })
  })
  await new Promise((r) => setTimeout(r, 800))
  await page.screenshot({
    path: 'D:\\Desktop\\学习开发\\AgentLearn\\scripts\\screenshot-cc-01-1.png',
    fullPage: false,
  })

  // 滚到 1.2 关键数据流
  await page.evaluate(() => {
    const h2s = [...document.querySelectorAll('h2')]
    const target = h2s.find((h) => h.textContent && h.textContent.includes('1.2'))
    if (target) target.scrollIntoView({ block: 'start' })
  })
  await new Promise((r) => setTimeout(r, 500))
  await page.screenshot({
    path: 'D:\\Desktop\\学习开发\\AgentLearn\\scripts\\screenshot-cc-01-2.png',
    fullPage: false,
  })

  // 滚到 2.2 工具调用完整生命周期（h3）
  await page.evaluate(() => {
    const h3s = [...document.querySelectorAll('h3')]
    const target = h3s.find((h) => h.textContent && h.textContent.includes('2.2'))
    if (target) target.scrollIntoView({ block: 'start' })
  })
  await new Promise((r) => setTimeout(r, 500))
  await page.screenshot({
    path: 'D:\\Desktop\\学习开发\\AgentLearn\\scripts\\screenshot-cc-01-3.png',
    fullPage: false,
  })

  // 滚到 类型/模块关系（h3）
  await page.evaluate(() => {
    const h3s = [...document.querySelectorAll('h3')]
    const target = h3s.find((h) => h.textContent && h.textContent.includes('类型/模块关系'))
    if (target) target.scrollIntoView({ block: 'start' })
  })
  await new Promise((r) => setTimeout(r, 500))
  await page.screenshot({
    path: 'D:\\Desktop\\学习开发\\AgentLearn\\scripts\\screenshot-cc-01-4.png',
    fullPage: false,
  })

  console.log('OK 4 screenshots saved')
} finally {
  await browser.close()
}
