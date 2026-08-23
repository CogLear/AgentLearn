// 批量截图：选 4 个有代表性的页面（最臃肿的几个），看脚本处理效果
import puppeteer from 'puppeteer-core'

const PAGES = [
  { file: '09-工具系统-Agent与MCP工具', label: '09' },
  { file: '12-工具系统-AI辅助与调试命令', label: '12' },
  { file: '16-Agent协调-Coordinator多Agent', label: '16' },
  { file: '24-UI-Buddy与多模态', label: '24' },
]

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
})

try {
  for (const p of PAGES) {
    const page = await browser.newPage()
    await page.setViewport({ width: 1280, height: 1800 })
    const url = `http://localhost:9876/project/claude-code-annotated-main/${p.file}`
    try {
      await page.goto(url, { waitUntil: 'networkidle0', timeout: 30000 })
      // 滚到第一个 mermaid 图
      await page.evaluate(() => {
        const m = document.querySelector('.mermaid-diagram')
        if (m) m.scrollIntoView({ block: 'start' })
      })
      await new Promise((r) => setTimeout(r, 800))
      await page.screenshot({
        path: `D:\\Desktop\\学习开发\\AgentLearn\\scripts\\screenshot-batch-${p.label}.png`,
        fullPage: false,
      })
      console.log(`OK ${p.label}: ${p.file}`)
    } catch (e) {
      console.log(`FAIL ${p.label}: ${p.file} - ${e.message}`)
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}
