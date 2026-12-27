import { chromium } from 'playwright-core';

const base = process.env.APP_URL ?? 'http://localhost:3456';
const viewports = [
  { name: '1920x1080', width: 1920, height: 1080, phone: false },
  { name: '1366x768', width: 1366, height: 768, phone: false },
  { name: '390x844', width: 390, height: 844, phone: true },
];

const longPgn = `[Event "Uzun parti"]
[White "Beyaz"]
[Black "Siyah"]
[Result "*"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7 11. c4 c6 12. cxb5 axb5 13. Nc3 Bb7 14. Bg5 b4 15. Nb1 h6 16. Bh4 c5 17. dxe5 Nxe4 18. Bxe7 Qxe7 19. exd6 Qf6 20. Nbd2 Nxd6 21. Nc4 Nxc4 22. Bxc4 Nb6 23. Ne5 Rae8 24. Bxf7+ Rxf7 25. Nxf7 Rxe1+ 26. Qxe1 Kxf7 27. Qe3 Qg5 28. Qxg5 hxg5 29. b3 Ke6 30. a3 Kd6 31. axb4 cxb4 32. Ra5 Nd5 33. f3 Bc8 34. Kf2 Bf5 35. Ra7 g6 36. Ra6+ Kc5 37. Ke1 Nf4 38. g3 Nxh3 39. Kd2 Kb5 40. Rd6 Kc5 41. Ra6 Nf2 42. g4 Bd3 43. Re6 *`;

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
    const plyText = [...document.querySelectorAll('p')]
      .map((node) => node.textContent ?? '')
      .find((text) => /^\d+ \/ \d+$/.test(text.trim()));
    const [ply, total] = (plyText ?? '0 / 0').split('/').map((part) => Number(part.trim()));
    return {
      scrollY: window.scrollY,
      boardTop: board?.getBoundingClientRect().top ?? null,
      activeVisible:
        Boolean(activeBox && listBox) &&
        activeBox.top >= visibleTop - 1 &&
        activeBox.bottom <= (listBox?.bottom ?? 0) + 1 &&
        activeBox.left >= (listBox?.left ?? 0) - 1 &&
        activeBox.right <= (listBox?.right ?? 0) + 1,
      activeText: active?.textContent ?? null,
      ply,
      total,
      plyText,
    };
  });
}

async function checkStep(page, start, label) {
  const now = await measure(page);
  assert(now.scrollY === 0, `${label}: window.scrollY is ${now.scrollY} at ${now.plyText}`);
  assert(
    now.boardTop === start.boardTop,
    `${label}: board top ${start.boardTop} -> ${now.boardTop} at ${now.plyText}`,
  );
  assert(
    now.activeVisible,
    `${label}: active move ${now.activeText} is not fully visible in the move list at ${now.plyText}`,
  );
  return now;
}

async function runViewport(browser, viewport) {
  const page = await browser.newPage({ viewport });
  page.setDefaultTimeout(60000);
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('textbox', { name: 'Parti metni (PGN)' }).fill(longPgn);
  await page.getByRole('button', { name: 'Partiyi aç', exact: true }).click();
  await page.getByRole('button', { name: 'Sonraki' }).waitFor();
  await page.getByText(/İnceleme bitti|hakkın doldu/).waitFor({ timeout: 240000 });
  const limited = await page.getByText(/hakkın doldu/).count();
  assert(limited === 0, `${viewport.name}: analysis stopped because the daily limit was reached`);

  const start = await measure(page);
  assert(start.total >= 40, `${viewport.name}: game has only ${start.total} plies`);
  assert(start.boardTop !== null, `${viewport.name}: board was not found`);
  assert(start.scrollY === 0, `${viewport.name}: page did not start at scrollY 0`);
  assert(start.activeVisible, `${viewport.name}: starting move is not visible in the move list`);

  let steps = 0;
  while (true) {
    const next = page.getByRole('button', { name: 'Sonraki' });
    if (await next.isDisabled()) break;
    await next.click();
    steps += 1;
    await page.waitForTimeout(30);
    await checkStep(page, start, `${viewport.name} Sonraki ${steps}`);
  }
  const end = await measure(page);
  assert(end.ply === end.total, `${viewport.name}: Sonraki stopped at ${end.plyText}`);

  let back = 0;
  while (true) {
    const now = await measure(page);
    if (now.ply === 0) break;
    await page.keyboard.press('ArrowLeft');
    back += 1;
    await page.waitForTimeout(30);
    await checkStep(page, start, `${viewport.name} ArrowLeft ${back}`);
  }

  console.log(
    `${viewport.name}: ${steps} Sonraki and ${back} ArrowLeft steps, scrollY stayed 0, board top ${start.boardTop}, active move stayed visible`,
  );
  await page.close();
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
  console.log('acceptance passed');
} finally {
  await browser.close();
}
