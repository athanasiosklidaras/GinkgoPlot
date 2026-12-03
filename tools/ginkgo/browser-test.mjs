// node tools/ginkgo/browser-test.mjs [absolute path to playwright]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(process.argv[2] || 'playwright');
const browser = await chromium.launch({ headless: true, channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 1500, height: 1100 }, reducedMotion: 'no-preference' });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const output = path.resolve('tools/ginkgo/test-output');
fs.mkdirSync(output, { recursive: true });
await page.clock.install();
await page.addInitScript(() => {
  let seed = 9281;
  Math.random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
});

async function visitDetails() {
  return page.evaluate(async () => {
    const active = document.querySelector('.ginkgo-perch.is-peeking');
    if (!active) return null;
    const img = active.querySelector('img');
    await img.decode();
    const sources = ['data:image/png;base64,' + document.getElementById('ginkgo-portrait').textContent.trim(),
      ...JSON.parse(document.getElementById('ginkgo-artwork').textContent)];
    const box = active.getBoundingClientRect();
    const header = document.querySelector('.topbar').getBoundingClientRect();
    return {
      perch: [...document.querySelectorAll('.ginkgo-perch')].indexOf(active),
      artwork: sources.indexOf(img.src),
      inside: box.top >= Math.max(0, header.bottom) && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth,
      decorative: active.getAttribute('aria-hidden') === 'true' && getComputedStyle(active).pointerEvents === 'none',
      outsideCanvas: !active.closest('#artboard'),
    };
  });
}

try {
  await page.goto(pathToFileURL(path.resolve('GinkgoPlot.html')).href);
  await page.waitForFunction(() => document.getElementById('plot-summary').textContent.includes('visible'));
  assert.equal(await page.locator('#ginkgo-visits-toggle').getAttribute('aria-checked'), 'true');
  assert.equal(await page.locator('.ginkgo-perch').count(), 14);
  assert.equal(await page.evaluate(() => JSON.parse(document.getElementById('ginkgo-artwork').textContent).length), 6);
  await page.clock.fastForward(6000);
  const positions = new Set(), artwork = new Set();
  let previous;
  for (let i = 0; i < 120; i++) {
    const current = await visitDetails();
    assert(current, 'An idle visit should be visible');
    assert(current.inside, 'Visits should fit below the header and inside the viewport');
    assert(current.decorative && current.outsideCanvas, 'Visits must not intercept plot controls or be exported');
    assert(current.artwork >= 0, 'Every visit uses bundled artwork');
    if (previous) {
      assert.notEqual(current.perch, previous.perch, 'Avoid repeating the same position');
      assert.notEqual(current.artwork, previous.artwork, 'Avoid repeating the same artwork');
    }
    positions.add(current.perch);
    artwork.add(current.artwork);
    previous = current;
    if (i < 119) await page.clock.fastForward(100000);
  }
  assert.equal(positions.size, 14, 'All panel and screen-edge positions should be reachable');
  assert.equal(artwork.size, 7, 'The original portrait and all six new stickers should appear');
  await page.screenshot({ path: path.join(output, 'desktop-visit.png'), animations: 'disabled' });
  assert.equal(await page.locator('.is-peeking span').evaluate(span => getComputedStyle(span).transform), 'matrix(1, 0, 0, 1, 0, 0)');
  console.log('PASS all 14 positions and all seven images appear at random without immediate repeats.');

  await page.locator('#ginkgo-invite').click();
  const summoned = await visitDetails();
  assert(summoned, 'Clicking the face should immediately summon Ginkgo');
  assert.notEqual(summoned.perch, previous.perch);
  assert.notEqual(summoned.artwork, previous.artwork);
  assert.equal(await page.locator('#ginkgo-visits-toggle').getAttribute('aria-checked'), 'true');
  assert.equal(await page.locator('#ginkgo-invite').getAttribute('aria-pressed'), null, 'The face is an action, not a toggle');
  await page.locator('.brand').screenshot({ path: path.join(output, 'header-controls-on.png') });
  await page.locator('#ginkgo-visits-toggle').click();
  assert.equal(await page.locator('#ginkgo-visits-toggle').getAttribute('aria-checked'), 'false');
  assert.equal(await page.locator('#ginkgo-visits').isChecked(), false);
  assert.equal(await page.locator('#ginkgo-invite img').evaluate(img => getComputedStyle(img).filter), 'grayscale(1)');
  assert.equal(await page.locator('.is-peeking').count(), 0);
  await page.clock.fastForward(120000);
  assert.equal(await page.locator('.is-peeking').count(), 0);
  await page.screenshot({ path: path.join(output, 'disabled.png') });
  await page.locator('.brand').screenshot({ path: path.join(output, 'header-controls-off.png') });
  await page.reload();
  await page.waitForFunction(() => document.getElementById('plot-summary').textContent.includes('visible'));
  assert.equal(await page.locator('#ginkgo-visits-toggle').getAttribute('aria-checked'), 'false');
  await page.clock.fastForward(120000);
  assert.equal(await page.locator('.is-peeking').count(), 0);
  await page.locator('#ginkgo-visits-toggle').focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#ginkgo-visits').isChecked(), true);
  await page.clock.fastForward(2500);
  assert(await visitDetails());
  console.log('PASS visits slider greys out the face, dismisses active visits, cancels timers, persists on reload, and supports keyboard activation.');

  await page.locator('#tab-plot').click();
  await page.locator('#ginkgo-visits').uncheck();
  assert.equal(await page.locator('#ginkgo-visits-toggle').getAttribute('aria-checked'), 'false');
  await page.locator('#ginkgo-invite').click();
  const firstPreview = await visitDetails();
  assert(firstPreview, 'Manual previews should appear immediately even when automatic visits are off');
  await page.locator('#ginkgo-invite').press('Enter');
  const secondPreview = await visitDetails();
  assert(secondPreview);
  assert.notEqual(firstPreview.perch, secondPreview.perch);
  assert.notEqual(firstPreview.artwork, secondPreview.artwork);
  assert.equal(await page.locator('#ginkgo-visits-toggle').getAttribute('aria-checked'), 'false');
  assert.equal(await page.evaluate(() => localStorage.getItem('ginkgoplot.ginkgo-visits')), 'off');
  await page.screenshot({ path: path.join(output, 'manual-preview.png'), animations: 'disabled' });
  await page.clock.fastForward(7000);
  assert.equal(await page.locator('.is-peeking').count(), 0, 'Manual previews should still hide automatically');
  await page.clock.fastForward(120000);
  assert.equal(await page.locator('.is-peeking').count(), 0, 'Manual previews must not restart disabled automatic visits');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('#ginkgo-show-now').click();
  assert(await visitDetails(), 'Explicit previews should work without animation under reduced motion');
  assert.equal(await page.locator('.is-peeking span').evaluate(span => getComputedStyle(span).transitionDuration), '0s');
  await page.clock.fastForward(7000);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  console.log('PASS immediate mouse and keyboard previews vary images and positions, respect reduced motion, and preserve disabled automatic visits.');
  await page.locator('#ginkgo-visits').check();
  assert.equal(await page.locator('#ginkgo-visits-toggle').getAttribute('aria-checked'), 'true');
  await page.clock.fastForward(2500);
  assert(await visitDetails());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.fastForward(120000);
  assert.equal(await page.locator('.is-peeking').count(), 0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.locator('#export-button').click();
  await page.clock.fastForward(120000);
  assert.equal(await page.locator('.is-peeking').count(), 0, 'Open menus should postpone visits');
  await page.locator('#export-button').click();
  await page.clock.fastForward(10000);
  assert(await visitDetails());
  await page.mouse.click(750, 110);
  assert.equal(await page.locator('.is-peeking').count(), 0, 'Interaction dismisses visits');
  console.log('PASS Figure setting stays synced; reduced motion, open menus, and interaction are respected.');

  await page.setViewportSize({ width: 320, height: 720 });
  await page.evaluate(() => scrollTo(0, 0));
  const faceBox = await page.locator('#ginkgo-invite').boundingBox();
  const sliderBox = await page.locator('#ginkgo-visits-toggle').boundingBox();
  assert(sliderBox.y >= faceBox.y + faceBox.height, 'The visits slider should sit beneath the face on phones');
  assert(sliderBox.x >= 0 && sliderBox.x + sliderBox.width <= 320);
  for (let i = 0; i < 25; i++) {
    await page.clock.fastForward(100000);
    const current = await visitDetails();
    assert(current?.inside, 'Phone-width visits should stay inside the visible viewport');
  }
  await page.screenshot({ path: path.join(output, 'phone-visit.png'), animations: 'disabled' });
  assert.deepEqual(errors, []);
  console.log('PASS phone-width placement and no browser errors.');
} finally {
  await browser.close();
}
