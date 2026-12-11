// Synthetic browser check; no server, accounts, media or live mirror required.
// Supply an existing Playwright module explicitly; this script installs nothing.
import {readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const args = process.argv.slice(2);
assert.equal(args.length, 2, 'Usage: node release-tools/verify-native-alert.mjs --playwright <module-entry>');
assert.equal(args[0], '--playwright');
const {chromium} = await import(pathToFileURL(resolve(args[1])).href);
const base = await readFile('public/style.css', 'utf8');
const after = await readFile('hardware-tools/linux/live-dashboard-v1/native-ui.css', 'utf8');
const marker = '/* This body-level outage notice is outside the rotated stage.';
assert.equal(after.split(marker).length, 2);
const before = after.slice(0, after.indexOf(marker));
const sha = value => createHash('sha256').update(value).digest('hex');
assert.equal(sha(before), '88262133050e7a5b9d2c191f67c66102f86f9d4d0d5b899cab6e6d766c1792e8');
assert.equal(sha(after), '6bc46e9b297413a21d8a93b11bd99f8b51dd607d9d8f8140bbf392589e13257a');
const report = {syntheticOnly: true, liveMirrorAccess: false, screenshotsSaved: false,
  viewport: [1920, 1080], baseStyleSha256: sha(base), beforeSha256: sha(before), afterSha256: sha(after), checks: []};
const browser = await chromium.launch({headless: true});
try {
  for (const [name, css, visible] of [['before', before, true], ['after', after, true], ['after-hidden', after, false]]) {
    const page = await browser.newPage({viewport: {width: 1920, height: 1080}, deviceScaleFactor: 1});
    await page.setContent(`<html><head><style>${base}\n${css}</style></head><body class="display-mode" data-native-video="1"><div id="connection-alert" class="notice" role="status" ${visible ? '' : 'hidden'}>Synthetic connection failure. The last available dashboard stays visible.</div><main class="mirror-stage"><div class="mirror-frame"><article class="mirror-display"></article></div></main></body></html>`);
    const bounds = await page.evaluate(() => {
      const rectangle = selector => {
        const r = document.querySelector(selector).getBoundingClientRect();
        return {x: r.x, y: r.y, width: r.width, height: r.height, bottom: r.bottom, right: r.right};
      };
      return {alert: rectangle('#connection-alert'), stage: rectangle('.mirror-stage')};
    });
    const png = await page.screenshot({omitBackground: true});
    const pixels = await page.evaluate(async b64 => {
      const image = new Image(); image.src = 'data:image/png;base64,' + b64; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
      const data = context.getImageData(0, 0, 1920, 1080).data;
      let firstRowNonzeroAlpha = 0, nonzero = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i]) {
        nonzero++; if (i < 1920 * 4) firstRowNonzeroAlpha++;
      }
      return {firstRowNonzeroAlpha, nonzero};
    }, png.toString('base64'));
    assert.deepEqual(bounds.stage, {x: 0, y: 0, width: 1920, height: 1080, bottom: 1080, right: 1920});
    if (name === 'before') assert.equal(pixels.firstRowNonzeroAlpha, 1100);
    else {
      assert.equal(pixels.firstRowNonzeroAlpha, 0);
      if (visible) {
        assert.equal(bounds.alert.x, 1820); assert.equal(bounds.alert.y, 48); assert.equal(bounds.alert.height, 984);
        assert.ok(bounds.alert.right <= 1890 && bounds.alert.bottom <= 1032);
        assert.ok(pixels.nonzero > 0, 'Warning must stay visible');
      } else assert.equal(pixels.nonzero, 0);
    }
    report.checks.push({name, ...bounds, ...pixels});
    await page.close();
  }
  report.passed = true;
} finally {
  await browser.close();
  await writeFile('release-tools/native-alert-check.json', JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify({passed: report.passed, syntheticChecks: report.checks.length, screenshotsSaved: false}));
