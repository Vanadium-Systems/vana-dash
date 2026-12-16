// Mobile load and interaction timings on a throttled phone (360x780, 4x CPU, Slow 4G).
// Cold = new browser context per run (empty cache); warm = same context, Home opened again after a priming load.
//   E2E_BASE=http://localhost:5174 E2E_EMAIL=... E2E_PASSWORD=... node e2e/perf-mobile.mjs
// Prints a markdown table: medians of RUNS runs, plus the JS transferred while Home loads (cold).
import { chromium } from 'playwright'

const BASE = process.env.E2E_BASE ?? 'http://localhost:5174'
const { E2E_EMAIL: EMAIL, E2E_PASSWORD: PASSWORD } = process.env
const RUNS = Number(process.env.E2E_RUNS ?? 3)
if (!EMAIL || !PASSWORD) throw new Error('E2E_EMAIL and E2E_PASSWORD are required')

const HOME_READY = '.home-grid:not([aria-busy])'
const MORE_BUTTON = '.mobile-bottom-nav button'
// The "Mai mult" sheet is a BottomSheet with the default role="dialog"; role="menu" is only set by ResponsiveMenu.
const SHEET = '[role=dialog]'
const MESSAGES_LINK = '.mobile-bottom-nav a[href="/messages"]'
// The local account has no chat key yet, so Messages shows the key-setup screen instead of a list; either counts as "ready".
const CONVERSATION_ROW = 'li[data-conversation-id], main button:has-text("Fă cheia de recuperare")'

const device = { viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 }
const browser = await chromium.launch({ args: ['--disable-gpu'] })

// Log in once without throttling; every measured context reuses the session cookie.
const loginContext = await browser.newContext(device)
const loginPage = await loginContext.newPage()
await loginPage.goto(`${BASE}/login`)
await loginPage.fill('input[type=email]', EMAIL)
await loginPage.fill('input[type=password]', PASSWORD)
await loginPage.keyboard.press('Enter')
await loginPage.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20_000 })
await loginPage.waitForSelector(HOME_READY, { timeout: 30_000 })
const storageState = await loginContext.storageState()
await loginContext.close()

async function throttle(page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  })
  const scripts = new Map()
  cdp.on('Network.responseReceived', (e) => {
    if (e.type === 'Script') scripts.set(e.requestId, { url: e.response.url, bytes: 0 })
  })
  cdp.on('Network.loadingFinished', (e) => {
    const s = scripts.get(e.requestId)
    if (s) s.bytes = e.encodedDataLength
  })
  return scripts
}

function lcpObserver() {
  window.__lcp = 0
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) window.__lcp = entry.startTime
  }).observe({ type: 'largest-contentful-paint', buffered: true })
}

async function measure(page, scripts, pathname) {
  await page.addInitScript(lcpObserver)
  const out = {}
  scripts.clear()
  const t0 = Date.now()
  await page.goto(BASE + pathname, { waitUntil: 'commit' })
  await page.waitForSelector(HOME_READY, { timeout: 60_000 })
  out.home = Date.now() - t0
  await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => {})
  out.lcp = await page.evaluate(() => window.__lcp)
  out.js = [...scripts.values()]

  const t1 = Date.now()
  await page.locator(MORE_BUTTON).last().tap()
  await page.waitForSelector(SHEET, { state: 'visible', timeout: 30_000 })
  out.more = Date.now() - t1
  await page.keyboard.press('Escape')
  await page.waitForSelector(SHEET, { state: 'detached', timeout: 10_000 }).catch(() => {})

  const t2 = Date.now()
  await page.locator(MESSAGES_LINK).tap()
  await page.waitForSelector(CONVERSATION_ROW, { state: 'visible', timeout: 60_000 })
  out.messages = Date.now() - t2
  return out
}

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
const cold = []
for (let i = 0; i < RUNS; i++) {
  const context = await browser.newContext({ ...device, storageState })
  const page = await context.newPage()
  const scripts = await throttle(page)
  cold.push(await measure(page, scripts, '/'))
  await context.close()
}

const warm = []
{
  const context = await browser.newContext({ ...device, storageState })
  const page = await context.newPage()
  const scripts = await throttle(page)
  await page.addInitScript(lcpObserver)
  await page.goto(BASE + '/')
  await page.waitForSelector(HOME_READY, { timeout: 60_000 })
  await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => {})
  for (let i = 0; i < RUNS; i++) {
    const t0 = Date.now()
    scripts.clear()
    await page.goto(BASE + '/', { waitUntil: 'commit' })
    await page.waitForSelector(HOME_READY, { timeout: 60_000 })
    const home = Date.now() - t0
    await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => {})
    const lcp = await page.evaluate(() => window.__lcp)
    const t1 = Date.now()
    await page.locator(MORE_BUTTON).last().tap()
    await page.waitForSelector(SHEET, { state: 'visible', timeout: 30_000 })
    const more = Date.now() - t1
    await page.keyboard.press('Escape')
    await page.waitForSelector(SHEET, { state: 'detached', timeout: 10_000 }).catch(() => {})
    const t2 = Date.now()
    await page.locator(MESSAGES_LINK).tap()
    await page.waitForSelector(CONVERSATION_ROW, { state: 'visible', timeout: 60_000 })
    warm.push({ home, lcp, more, messages: Date.now() - t2, js: [...scripts.values()] })
  }
  await context.close()
}
await browser.close()

const ms = (runs, key) => `${Math.round(median(runs.map((r) => r[key])))} ms`
const kb = (n) => `${(n / 1024).toFixed(1)} KB`
console.log(`Medians of ${RUNS} runs, 360x780 @3x, CPU 4x, Slow 4G (150 ms, 1.6/0.75 Mbps), ${BASE}\n`)
console.log('| Metric | Cold | Warm |')
console.log('|---|---|---|')
console.log(`| Home: start to first content (\`${HOME_READY}\`) | ${ms(cold, 'home')} | ${ms(warm, 'home')} |`)
console.log(`| Home: LCP | ${ms(cold, 'lcp')} | ${ms(warm, 'lcp')} |`)
console.log(`| Tap "Mai mult" to sheet (\`${SHEET}\`) | ${ms(cold, 'more')} | ${ms(warm, 'more')} |`)
console.log(`| Tap Mesaje to list or key-setup screen | ${ms(cold, 'messages')} | ${ms(warm, 'messages')} |`)

const js = cold[Math.floor(cold.length / 2)].js
const total = js.reduce((n, s) => n + s.bytes, 0)
console.log(`\nJS on Home (cold, run ${Math.floor(cold.length / 2) + 1}, incl. Home content wait to network idle): ${js.length} files, ${kb(total)} transferred\n`)
console.log('| # | Chunk | Transfer |')
console.log('|---|---|---|')
js.sort((a, b) => b.bytes - a.bytes)
  .slice(0, 10)
  .forEach((s, i) => console.log(`| ${i + 1} | ${new URL(s.url).pathname} | ${kb(s.bytes)} |`))
