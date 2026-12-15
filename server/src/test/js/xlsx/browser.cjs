// From repo root: node server/src/test/js/xlsx/browser.cjs [cached missing ...]
// Requires Chrome, playwright, openpyxl, the project JDK and FREEMARKER_JAR (2.3.32+).
// TEST_EDIT=true enables EAP editing. TEST_FALLBACK=true exercises the EAP worker fallback.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'xlsx-'));
const resources = path.resolve('server/src/main/resources');
let fixture, html;
const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost').pathname;
    if (url === '/') return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
    const file = url === '/selection.xlsx' ? fixture : path.join(resources, 'static', url);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
    if (file.endsWith('.js')) res.setHeader('Content-Type', 'text/javascript');
    if (file.endsWith('.css')) res.setHeader('Content-Type', 'text/css');
    fs.createReadStream(file).pipe(res);
});
async function run() {
    if (!process.env.FREEMARKER_JAR) throw new Error('Set FREEMARKER_JAR to the local FreeMarker jar');
    execFileSync('python3', [path.join(__dirname, 'fixtures.py'), dir, ...process.argv.slice(2)]);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port + '/';
    html = execFileSync('java', [
        '-Dtest.edit=' + (process.env.TEST_EDIT || 'false'),
        '-cp',
        process.env.FREEMARKER_JAR,
        path.join(__dirname, 'RenderPreview.java'),
        resources + '/web',
        base,
    ]);
    const fallback = process.env.TEST_FALLBACK === 'true';
    const browser = await chromium.launch({ channel: 'chrome' });
    try {
        for (const name of process.argv.length > 2
            ? process.argv.slice(2)
            : [
                  'cached',
                  'missing',
                  'empty',
                  'hidden',
                  'large',
                  'whole',
                  'external',
                  'range',
                  'plain',
                  'nocache',
                  'future',
                  'saved',
                  'wide',
                  'unicode',
                  'x14',
                  'huge',
              ]) {
            fixture = path.join(dir, name + '.xlsx');
            if (!fs.existsSync(fixture)) throw new Error('Unknown fixture ' + name);
            const page = await browser.newPage();
            const errors = [];
            if (fallback)
                await page.addInitScript(() => {
                    const Worker = window.Worker;
                    window.Worker = class extends Worker {
                        constructor(url, ...args) {
                            if (String(url).includes('luckyexcel-worker'))
                                throw new Error('Worker unavailable');
                            super(url, ...args);
                        }
                    };
                });
            let worker = false;
            page.on('worker', (w) => {
                if (w.url().includes('luckyexcel-worker')) worker = true;
            });
            page.on('pageerror', (e) => {
                errors.push(e.message);
                console.error(e.message);
            });
            page.on('dialog', (d) => {
                errors.push(d.message());
                d.dismiss();
            });
            page.setDefaultTimeout(name === 'huge' ? 30000 : 6000);
            const start = Date.now();

            await page.goto(base);
            await page.locator('#luckysheet canvas').first().waitFor({ state: 'attached' });
            const canvasMs = Date.now() - start;
            // Wait for the grid's deferred initial selection before clicking B4.
            await page.waitForTimeout(1100);
            await page.waitForFunction(() => window.luckysheet && luckysheet.getCellValue(3, 1) === 'Alpha');
            await page.locator('#button-area').waitFor({ state: 'visible' });
            const values = () => page.evaluate(() => [12, 18, 19].map((r) => luckysheet.getCellValue(r, 6)));
            const locked = ['large', 'whole', 'external', 'range', 'future', 'huge'].includes(name);

            if (html.includes('luckyexcel-worker')) assert.equal(worker, !fallback);
            assert.equal(await page.locator('#formula-warning').isVisible(), locked);
            if (name !== 'plain') {
                const initial = ['saved', 'empty'].includes(name) ? '旧值' : '图4';
                assert.deepEqual(await values(), [initial, 'Alpha', 'Alpha']);
            }
            const grid = await page.locator('#luckysheet-cell-main').boundingBox();
            await page.mouse.click(grid.x + 100, grid.y + 73);
            const button = page.locator('#luckysheet-dataVerification-dropdown-btn');
            if (locked) {
                assert.equal(await button.isVisible(), false);
                await page.keyboard.type('XYZ');
                await page.keyboard.press('Enter');
                assert.equal(await page.evaluate(() => luckysheet.getCellValue(3, 1)), 'Alpha');
            } else {
                await button.click({ timeout: 1800 });
                if (name === 'unicode') await page.getByText('测试', { exact: true }).waitFor();
                await page.getByText('Beta', { exact: true }).first().click();
                await page.waitForFunction(() => luckysheet.getCellValue(3, 1) === 'Beta');
                if (name !== 'plain') {
                    await page.waitForFunction(() => luckysheet.getCellValue(12, 6) === '图5');
                    assert.deepEqual(await values(), ['图5', 'Beta', 'Beta']);
                    await page.mouse.click(grid.x + 100, grid.y + 73);
                    await button.click({ timeout: 1800 });
                    await page.getByText('Alpha', { exact: true }).first().click();
                    await page.waitForFunction(() => luckysheet.getCellValue(12, 6) === '图4');
                    assert.deepEqual(await values(), ['图4', 'Alpha', 'Alpha']);
                }
            }
            assert.deepEqual(errors, []);
            console.log('PASS', name, 'canvas ms', canvasMs);
            await page.close();
        }
    } finally {
        await browser.close();
    }
}
run()
    .catch((e) => {
        console.error(e);
        process.exitCode = 1;
    })
    .finally(() => {
        server.close();
        fs.rmSync(dir, { recursive: true, force: true });
    });
