// Optional local check with Playwright and Chrome. No live API or sign-in required.
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const signedIn = process.argv.includes('--signed-in');
const origin = signedIn ? 'https://dashboard.3dowon.com' : 'http://localhost';
// Exercise real toolbar fields as well as the synthetic components on empty pages.
function inconsistentControls(element) {
  const height = innerWidth <= 760 ? 36 : 40;
  const selector = '.btn, .ui-button, .ui-actions button, .sw-tools button, .retro-tool, .library-tags button, select, input:is([type=text],[type=search],[type=number],[type=date],[type=time],:not([type])), #root :is(nav,.tools,.heading,.actions,.sheetfooter,.empty,.error,.purchase-nav,.purchase-filters) button';
  return [...element.querySelectorAll(selector)].filter(n => {
    if (!n.offsetWidth || n.matches('.gridwrap *,#opsProjectSwitch,.pc-settings,.retro-control,.ideas-canvas *,select[multiple]')) return false;
    const style = getComputedStyle(n);
    return n.offsetHeight !== height || style.fontSize !== '14px' || style.borderRadius !== '8px';
  }).map(n => [n.id || n.className || n.tagName, n.offsetHeight, getComputedStyle(n).fontSize, getComputedStyle(n).borderRadius]);
}

const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const mode of ['card', 'pixel']) {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    await page.addInitScript(value => localStorage.setItem('workspace.homeGraphic', value), mode);
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (signedIn && ['https://api.3dowon.com/api/me', 'https://api.3dowon.com/api/transfers'].includes(url.href)) {
        return route.fulfill({ json: url.pathname === '/api/me' ? { login: 'test' } : { documents: [] }, headers: {
          'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true'
        } });
      }
      const path = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
      if (url.origin === origin && path.startsWith(root) && !path.slice(root.length).split(sep).some(part => part.startsWith('.')) &&
          /\.(html|js|css|woff2|png|svg|webp|ico)$/.test(path) && existsSync(path)) {
        return route.fulfill({ path });
      }
      return route.fulfill({ status: 404, body: '{}' });
    });
    await page.goto(origin + '/#home');
    await page.waitForSelector('html[data-home-graphic="' + mode + '"]');
    if (signedIn) await page.waitForSelector('html[data-signed-in]');
    await page.evaluate(() => document.fonts.load('400 16px "Pretendard Variable"', '한글 ABC 0123456789'));
    const digitWidths = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.display = 'inline-block';
      document.body.append(probe);
      const widths = Array.from('0123456789', digit => {
        probe.textContent = digit;
        return probe.getBoundingClientRect().width;
      });
      probe.remove();
      return widths;
    });
    assert.ok(digitWidths[0] > 0 && new Set(digitWidths).size === 1, mode + ' digit widths');
    const screens = await page.locator('[data-screen]').evaluateAll(nodes => nodes.map(n => n.dataset.screen));
    assert.ok(screens.length);
    for (const width of [360, 390, 760, 1366]) {
      await page.setViewportSize({ width, height: 850 });
      for (const screen of screens) {
        await page.evaluate(id => { location.hash = id; }, screen);
        const panel = page.locator('[data-screen="' + screen + '"]');
        await panel.waitFor({ state: 'visible' });
        assert.equal(await panel.locator('.session-badge:visible').count(), Number(signedIn), mode + ' ' + screen + ' ' + width);
        if (screen === 'transfers') {
          const inset = width <= 760 ? 8 : 16;
          const arrow = width <= 760 ? 12 : 16;
          for (const id of ['transferUpload','transferRefresh']) {
            const geometry = await panel.locator('#' + id).evaluate(button => {
              const style = getComputedStyle(button), icon = getComputedStyle(button, '::before');
              return [icon.width,icon.height,style.columnGap,style.paddingLeft,style.paddingRight,style.alignItems];
            });
            assert.deepEqual(geometry,['16px','16px','8px',inset+'px',inset+'px','center'],mode+' '+id+' '+width);
          }
          const select = await panel.locator('#transferMinutes').evaluate(field => {
            const style = getComputedStyle(field);
            return [style.backgroundPositionX,style.backgroundPositionY,style.backgroundSize,style.paddingRight];
          });
          assert.deepEqual(select,['calc(100% - '+arrow+'px)','50%','16px 16px',(arrow+24)+'px'],mode+' dropdown '+width);
          assert.equal(await panel.locator('.library-toolbar').evaluate(n => getComputedStyle(n).backgroundColor), 'rgba(0, 0, 0, 0)');
          assert.equal(await panel.locator('.page-intro,.transfer-footnote,.retro-page-status').count(), 0);
          if (signedIn) {
            assert.equal(await panel.locator('.session-badge').innerText(), 'Signed in');
            assert.equal(await panel.locator('#transferConnect').isVisible(), false);
          }
        }
        const metrics = await panel.evaluate(async element => {
          await document.fonts.ready;
          await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
          const sample = document.createElement('div');
          sample.className = 'ui-section';
          sample.innerHTML = '<div class="ui-stack ui-card"><p>이름</p><input aria-label="이름"><select aria-label="항목"><option>항목</option></select><div class="ui-actions"><button class="btn">저장</button><button>취소</button></div></div>';
          element.append(sample);
          const gaps = [sample, ...sample.querySelectorAll('div')].map(n => getComputedStyle(n).gap);
          const controls = [...sample.querySelectorAll('button,input,select')];
          const heights = controls.map(n => n.offsetHeight);
          const inconsistentType = [...element.querySelectorAll('*')].filter(n => {
            if (!n.getClientRects().length || n.closest('.room-hint text,#sketchSource,.sketch-code-view pre')) return false;
            if (!n.matches('input, select, textarea, button') &&
                ![...n.childNodes].some(child => child.nodeType === 3 && child.textContent.trim())) return false;
            const style = getComputedStyle(n);
            return !style.fontFamily.startsWith('"Pretendard Variable"') || style.fontVariantNumeric !== 'tabular-nums';
          }).map(n => n.id || n.tagName).slice(0, 5);
          const card = getComputedStyle(sample.firstElementChild);
          const cardStyle = [card.padding, card.borderRadius];
          sample.remove();
          return { gaps, heights, cardStyle, inconsistentType, overflow: document.documentElement.scrollWidth - innerWidth };
        });
        const label = [mode, width, screen, JSON.stringify(metrics)].join(' ');
        assert.deepEqual(metrics.gaps, [width <= 760 ? '16px' : '24px', '16px', '8px'], label);
        assert.ok(metrics.heights.every(h => h === (width <= 760 ? 36 : 40)), label);
        assert.deepEqual(metrics.cardStyle, [width <= 760 ? '16px' : '24px', '12px'], label);
        assert.deepEqual(await panel.evaluate(inconsistentControls), [], label);
        assert.deepEqual(metrics.inconsistentType, [], label);
        assert.ok(metrics.overflow <= 0, label);
      }
    }
    await page.goto(origin + '/hardware/index.html');
    await page.waitForSelector('#root .tools');
    for (const width of [360, 390, 760, 1366]) {
      await page.setViewportSize({ width, height: 850 });
      assert.deepEqual(await page.locator('#root').evaluate(inconsistentControls), [], mode + ' hardware ' + width);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), mode + ' hardware overflow ' + width);
    }
    console.log(mode, screens.length, 'screens and purchase sheet passed');
    await page.close();
  }
} finally {
  await browser.close();
}
