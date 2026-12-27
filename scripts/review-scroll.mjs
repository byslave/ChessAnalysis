import { chromium } from 'playwright-core';

const base = process.env.APP_URL ?? 'http://localhost:3456';
const viewports = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1440, height: 900 },
];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function measure(page) {
  return page.evaluate(() => {
    const board = document.querySelector('#oyun-tahtasi-board');
    const list = document.querySelector('nav[aria-label="Hamle listesi"]');
    const active = list?.querySelector('[aria-current="true"], [aria-current="step"]');
    const listBox = list?.getBoundingClientRect();
    const activeBox = active?.getBoundingClientRect();
    const header = list?.querySelector('.sticky');
    const headerBox = header?.getBoundingClientRect();
    const visibleTop = Math.max(listBox?.top ?? 0, headerBox?.bottom ?? listBox?.top ?? 0);
    return {
      scrollY: window.scrollY,
      boardTop: board?.getBoundingClientRect().top ?? null,
      activeVisible:
        Boolean(activeBox && listBox) &&
        activeBox.top >= visibleTop - 1 &&
        activeBox.bottom <= (listBox?.bottom ?? 0) + 1 &&
        activeBox.left >= (listBox?.left ?? 0) - 1 &&
        activeBox.right <= (listBox?.right ?? 0) + 1 &&
        activeBox.top >= 0 &&
        activeBox.bottom <= window.innerHeight &&
        (listBox?.bottom ?? 0) > 0 &&
        (listBox?.top ?? 0) < window.innerHeight,
      activeText: active?.textContent ?? null,
      ply: [...document.querySelectorAll('p')]
        .map((node) => node.textContent ?? '')
        .find((text) => /^\d+ \/ \d+$/.test(text.trim())),
    };
  });
}

async function checkStep(page, start, label) {
  const now = await measure(page);
  assert(now.scrollY === start.scrollY, `${label}: window.scrollY ${start.scrollY} -> ${now.scrollY} at ${now.ply}`);
  assert(
    now.boardTop === start.boardTop,
    `${label}: board top ${start.boardTop} -> ${now.boardTop} at ${now.ply}`,
  );
  assert(now.activeVisible, `${label}: active move ${now.activeText} is not fully visible in the move list at ${now.ply}`);
}

async function runViewport(browser, viewport) {
  const page = await browser.newPage({ viewport });
  page.setDefaultTimeout(60000);
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Örnek partiyi aç' }).click();
  await page.getByRole('button', { name: 'Sonraki' }).waitFor();
  await page.getByText(/İnceleme bitti|hakkın doldu/).waitFor({ timeout: 180000 });
  await page.evaluate(() => window.scrollTo(0, 0));

  const start = await measure(page);
  assert(start.boardTop !== null, `${viewport.name}: board was not found`);
  assert(start.activeVisible, `${viewport.name}: starting move is not visible in the move list`);

  for (let step = 1; step <= 40; step += 1) {
    const next = page.getByRole('button', { name: 'Sonraki' });
    if (!(await next.isDisabled())) await next.click();
    await page.waitForTimeout(40);
    await checkStep(page, start, `${viewport.name} Sonraki ${step}`);
  }

  await page.getByRole('button', { name: 'Başa' }).click();
  await page.waitForTimeout(40);
  const afterHome = await measure(page);
  assert(afterHome.scrollY === start.scrollY, `${viewport.name}: Başa changed window.scrollY`);
  assert(afterHome.boardTop === start.boardTop, `${viewport.name}: Başa changed the board top`);

  for (let step = 1; step <= 40; step += 1) {
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(40);
    await checkStep(page, start, `${viewport.name} ArrowRight ${step}`);
  }

  await page.close();
  console.log(`${viewport.name}: scrollY and board top stayed put`);
}

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/local/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox'],
});

try {
  for (const viewport of viewports) {
    await runViewport(browser, viewport);
  }
} finally {
  await browser.close();
}
