import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import {
    approachDoor,
    choosePad,
    enterHall,
    verifyHallReturn,
    waitRoom,
    waitStandby,
} from './entry.mjs';

const address = process.argv[2];
if (!address) throw Error('Usage: node qa/lifecycle.mjs http://127.0.0.1:PORT/bloom-community/');
const entry = new URL('../bloom-soulmori/?bloomCommunity=3', address).href;
const sdk = new URL('src/integration/bridge.js', address).href;

// Only replace the game's entry document. The hall, host and v3 client use production code.
async function fixture(sdk, scenario) {
    const { joinCommunity } = await import(sdk);
    const { parent, location, document } = globalThis;
    const data = document.body.dataset;
    data.documentId = crypto.randomUUID();
    if (scenario === 'old-client') {
        parent.postMessage(
            {
                channel: 'bloom.community.lifecycle',
                version: 2,
                type: 'ready',
                bootId: crypto.randomUUID(),
            },
            location.origin,
        );
        return;
    }
    globalThis.addEventListener('message', (event) => {
        if (data.scenario !== 'no-pong' || event.data?.type !== 'ping') return;
        if (data.replyOnce) {
            delete data.replyOnce;
            return;
        }
        event.stopImmediatePropagation();
        document.body.textContent = 'ping';
    });
    const actions = [
        { id: 'equipment', surface: 'panel' },
        { id: 'showcase', surface: 'panel' },
        { id: 'multi', surface: 'game' },
    ];
    if (scenario !== 'unsupported') actions.push({ id: 'solo', surface: 'game' });
    if (scenario !== 'missing-entry') {
        const link = document.createElement('link');
        link.rel = 'modulepreload';
        link.href = sdk;
        link.dataset.communityEntry = '';
        document.head.append(link);
        if (scenario === 'duplicate-entry') document.head.append(link.cloneNode());
    }
    joinCommunity({
        actions,
        prepare() {
            if (scenario === 'prepare-error') throw Error('Fixture preparation failure');
            data.prepared = String(Number(data.prepared ?? 0) + 1);
        },
        async activate(connection) {
            data.action = connection.action;
            data.launchId = connection.launchId;
            if (data.scenario === 'early-return') return connection.requestReturn();
            if (data.scenario === 'startup') return;
            if (connection.surface === 'panel') {
                connection.onDeactivate(() => {
                    data.aborted = String(connection.signal.aborted);
                    delete data.action;
                });
                connection.onClose(() => {
                    if (data.scenario !== 'stalled-close') return connection.requestReturn();
                    document.body.textContent += 'saving';
                    return new Promise(() => {});
                });
            }
            connection.ready();
        },
    });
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
    const state = (name) => page.locator(`#game[data-bridge="${name}"]`).waitFor();
    const back = page.locator('#back');
    const game = page.frameLocator('#game iframe');
    const body = game.locator('body[data-document-id]');
    let client, frame, documentId;
    await page.route(entry, (route) =>
        route.fulfill({
            contentType: 'text/html',
            body: `<script src="/bloom-community/vendor/browser-loader.js"></script><script type="module">await (${fixture})(${JSON.stringify(sdk)}, "${client}")</script><body>`,
        }),
    );
    async function visit(scenario) {
        client = scenario;
        await page.goto(address + '?debug=1');
        await waitRoom(page, null);
        await enterHall(page);
        frame = await page.locator('#game[hidden] iframe').elementHandle();
        documentId = await body.getAttribute('data-document-id');
    }
    // A document that fails preparation never enters the room: the loading
    // gate shows the failure with retry and plaza-return buttons instead.
    async function visitGateFailure(scenario, reason) {
        client = scenario;
        await page.goto(address + '?debug=1');
        await waitRoom(page, null);
        assert.equal(await page.locator('#game iframe').count(), 0);
        await approachDoor(page);
        await page.locator('#journeyActions').waitFor();
        assert.match(await page.locator('#journeyStatus').innerText(), reason);
        assert.equal(await page.locator('html').getAttribute('data-scene'), 'loading');
        client = 'normal';
        await page.locator('#journeyRetry').click();
        await waitRoom(page, 'soulmori');
        await page.keyboard.up('w');
        await waitStandby(page);
        assert.equal(await body.getAttribute('data-prepared'), '1');
        assert.deepEqual(errors, []);
        console.log('PASS gate failure:', scenario);
    }
    async function launch(scenario, pad = 'solo') {
        await body.evaluate((el, value) => (el.dataset.scenario = value), scenario);
        await choosePad(page, pad);
    }
    async function returned(scenario, reuse = false) {
        // A return before ready can finish between polls. Wait for the new document,
        // not merely a hidden iframe (which also matches before stepping onto the pad).
        if (!reuse)
            await game
                .locator(`body[data-document-id]:not([data-document-id="${documentId}"])`)
                .waitFor({ state: 'attached' });
        await verifyHallReturn(page);
        assert.ok(
            await frame.evaluate((el) => el === globalThis.document.querySelector('#game iframe')),
        );
        const next = await body.getAttribute('data-document-id');
        assert.ok(next);
        assert.equal(next === documentId, reuse, scenario);
        documentId = next;
        assert.equal(await body.getAttribute('data-prepared'), '1');
        assert.equal(await body.getAttribute('data-action'), null);
        if (reuse) assert.equal(await body.getAttribute('data-aborted'), 'true');
        assert.deepEqual(errors, []);
        console.log('PASS', scenario);
    }
    for (const [scenario, reason] of [
        ['old-client', /SDK 버전/],
        ['prepare-error', /준비하지 못/],
        ['missing-entry', /준비하지 못/],
        ['duplicate-entry', /준비하지 못/],
    ]) {
        await visitGateFailure(scenario, reason);
    }
    {
        // Unsupported actions only fail at activation, inside the room.
        await visit('unsupported');
        await choosePad(page, 'solo');
        await state('failed');
        assert.match(await page.locator('#game-status').innerText(), /지원하지 않/);
        assert.equal(await body.getAttribute('data-action'), null);
        client = 'normal';
        await back.click();
        await returned('unsupported');
    }
    const launches = new Set();
    for (const id of ['showcase', 'equipment', 'showcase']) {
        await launch('normal', id);
        await state('ready');
        assert.equal(await body.getAttribute('data-action'), id);
        const launchId = await body.getAttribute('data-launch-id');
        assert.ok(launchId && !launches.has(launchId));
        launches.add(launchId);
        await page.locator('#panelClose').click();
        await returned('reused panel: ' + id, true);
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
