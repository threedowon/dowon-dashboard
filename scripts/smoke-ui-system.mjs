// Optional local check with Playwright and Chrome. No live API or sign-in required.
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const origin = 'http://localhost';
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const mode of ['card', 'pixel']) {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    await page.addInitScript(value => localStorage.setItem('workspace.homeGraphic', value), mode);
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      const path = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
      if (url.origin === origin && path.startsWith(root) && !path.includes(sep + '.') &&
          /\.(html|js|css|woff2|png|svg|webp|ico)$/.test(path) && existsSync(path)) {
        return route.fulfill({ path });
      }
      return route.fulfill({ status: 404, body: '{}' });
    });
    await page.goto(origin + '/#home');
    await page.waitForSelector('html[data-home-graphic="' + mode + '"]');
    const screens = await page.locator('[data-screen]').evaluateAll(nodes => nodes.map(n => n.dataset.screen));
    assert.ok(screens.length);
    for (const width of [360, 390, 760, 1366]) {
      await page.setViewportSize({ width, height: 850 });
      for (const screen of screens) {
        await page.evaluate(id => { location.hash = id; }, screen);
        const panel = page.locator('[data-screen="' + screen + '"]');
        await panel.waitFor({ state: 'visible' });
        const metrics = await panel.evaluate(async element => {
          await document.fonts.ready;
          await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
          const sample = document.createElement('div');
          sample.className = 'ui-section';
          sample.innerHTML = '<div class="ui-stack"><p>이름</p><div class="ui-actions"><button class="btn">저장</button><button>취소</button></div></div>';
          element.append(sample);
          const gaps = [sample, ...sample.querySelectorAll('div')].map(n => getComputedStyle(n).gap);
          const controls = [...sample.querySelectorAll('button')];
          const heights = controls.map(n => n.offsetHeight);
          const fonts = controls.map(n => getComputedStyle(n).fontFamily);
          sample.remove();
          return { gaps, heights, fonts, overflow: document.documentElement.scrollWidth - innerWidth };
        });
        const label = [mode, width, screen, JSON.stringify(metrics)].join(' ');
        assert.deepEqual(metrics.gaps, ['24px', '16px', '8px'], label);
        assert.ok(metrics.heights.every(h => h >= (width <= 760 ? 48 : 40)), label);
        assert.ok(metrics.fonts.every(f => f.includes('Pretendard')), label);
        assert.ok(metrics.overflow <= 0, label);
      }
    }
    console.log(mode, screens.length, 'screens passed');
    await page.close();
  }
} finally {
  await browser.close();
}
