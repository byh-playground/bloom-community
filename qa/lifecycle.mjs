import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { choosePad, enterHall, verifyHallReturn, waitRoom } from './entry.mjs';

const address = process.argv[2];
if (!address) throw Error('Usage: node qa/lifecycle.mjs http://127.0.0.1:PORT/bloom-community/');
const entry = new URL('../bloom-soulmori/?bloomCommunity=2', address).href;
const sdk = new URL('src/integration/bridge.js', address).href;

// Only replace the game's entry document. The hall, host and v2 client use production code.
async function fixture(sdk, scenario) {
    const { joinCommunity } = await import(sdk);
    const { parent, location, document } = globalThis;
    if (scenario === 'old-client') {
        parent.postMessage(
            {
                channel: 'bloom.community.lifecycle',
                version: 1,
                type: 'ready',
                bootId: crypto.randomUUID(),
            },
            location.origin,
        );
        return;
    }
    if (scenario === 'no-pong')
        globalThis.addEventListener('message', (event) => {
            if (event.data?.type !== 'ping') return;
            if (document.body.dataset.replyOnce) {
                delete document.body.dataset.replyOnce;
                return;
            }
            event.stopImmediatePropagation();
            document.body.textContent = 'ping';
        });
    const actions = [{ id: 'equipment', surface: 'panel' }];
    if (scenario !== 'unsupported') actions.push({ id: 'solo', surface: 'game' });
    const connection = await joinCommunity({ actions }).catch((error) => {
        if (scenario !== 'unsupported') throw error;
        document.body.textContent = error.message;
    });
    if (!connection) return;
    if (scenario === 'early-return') return connection.requestReturn();
    if (scenario === 'startup') return;
    connection.onClose(() => {
        document.body.textContent += 'saving';
        return new Promise(() => {});
    });
    connection.ready();
}

const browser = await chromium.launch({
    executablePath: process.env.COMMUNITY_QA_BROWSER || undefined,
    args:
        process.env.COMMUNITY_QA_BROWSER && process.platform === 'win32'
            ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
            : ['--enable-unsafe-swiftshader'],
});
try {
    const page = await browser.newPage({
        viewport: { width: 960, height: 540 },
        serviceWorkers: 'block',
    });
    page.setDefaultTimeout(13000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.clock.install();
    await page.goto(address + '?debug=1');
    await waitRoom(page, null);
    await enterHall(page);
    const state = (name) => page.locator(`#game[data-bridge="${name}"]`).waitFor();
    const back = page.locator('#back');
    const body = page.frameLocator('#game iframe').locator('body');
    async function launch(scenario, pad = 'solo') {
        await page.route(
            entry,
            (route) =>
                route.fulfill({
                    contentType: 'text/html',
                    body: `<script type="module">await (${fixture})(${JSON.stringify(sdk)}, "${scenario}")</script><body>`,
                }),
            { times: 1 },
        );
        await Promise.all([page.waitForRequest(entry), choosePad(page, pad)]);
    }
    async function returned(scenario) {
        await verifyHallReturn(page);
        assert.deepEqual(errors, []);
        console.log('PASS', scenario);
    }
    for (const [scenario, reason] of [
        ['old-client', /SDK 버전/],
        ['unsupported', /지원하지 않/],
    ]) {
        await launch(scenario);
        await state('failed');
        assert.match(await page.locator('#game-status').innerText(), reason);
        if (scenario === 'unsupported')
            await body.filter({ hasText: '지원하지 않는' }).waitFor({ state: 'attached' });
        await back.click();
        await returned(scenario);
    }
    await launch('early-return');
    await returned('return before ready');

    await launch('startup');
    await state('starting');
    await back.click();
    await returned('cancel startup');

    await launch('startup');
    await state('starting');
    await page.clock.fastForward(46000);
    await state('failed');
    assert.match(await page.locator('#game-status').innerText(), /시간이 초과/);
    await back.click();
    await returned('startup timeout');

    async function forceReturn(stalled) {
        for (const accept of [false, true]) {
            let dialogType;
            page.once('dialog', (dialog) => {
                dialogType = dialog.type();
                return accept ? dialog.accept() : dialog.dismiss();
            });
            await back.click();
            assert.equal(dialogType, 'confirm');
            if (!accept) await state(stalled);
        }
    }
    await launch('no-pong');
    await state('ready');
    await page.clock.fastForward(5000);
    await body.filter({ hasText: 'ping' }).waitFor({ state: 'attached' });
    await page.clock.fastForward(17000);
    await state('unresponsive');
    await page.locator('#waitMore').click();
    await state('checking');
    await page.clock.fastForward(5000);
    await state('unresponsive');
    // Let the SDK handle one retry normally, then simulate a second outage.
    await body.evaluate((element) => (element.dataset.replyOnce = 'yes'));
    await page.locator('#waitMore').click();
    await state('ready');
    await page.clock.fastForward(21000);
    await state('unresponsive');
    await forceReturn('unresponsive');
    await returned('heartbeat timeout, recheck, recovery, then forced return');

    await launch('stalled-close', 'equipment');
    await state('ready');
    await page.locator('#panelClose').click();
    await state('closing');
    await body.filter({ hasText: 'saving' }).waitFor({ state: 'attached' });
    await page.clock.fastForward(11000);
    await state('delayed');
    await page.locator('#waitMore').click();
    await state('closing');
    await page.clock.fastForward(11000);
    await state('delayed');
    assert.equal(await body.textContent(), 'saving');
    await forceReturn('delayed');
    await returned('wait, cancel force close, then confirm');
} finally {
    await browser.close();
}
