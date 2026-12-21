import { enterHall, choosePad, leaveHall, verifyHallReturn, verifyReturn } from './entry.mjs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const address = process.argv[2];
if (!address) throw new Error('Usage: node qa/soulmori.mjs http://127.0.0.1:PORT/bloom-community/');
const soulmori = new URL('../bloom-soulmori/', address).href;
const browser = await chromium.launch({
    executablePath: process.env.COMMUNITY_QA_BROWSER || undefined,
    args:
        process.env.COMMUNITY_QA_BROWSER && process.platform === 'win32'
            ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
            : ['--enable-unsafe-swiftshader'],
});
try {
    const context = await browser.newContext({
        viewport: { width: 960, height: 540 },
        serviceWorkers: 'block',
    });
    const page = await context.newPage();
    page.setDefaultTimeout(13000);
    const requests = [];
    const errors = [];
    page.on('request', (request) => {
        if (request.url().includes('.workers.dev/')) requests.push(request.url());
    });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*.workers.dev/**', (route) => route.abort());
    await page.addInitScript(() => {
        globalThis.bloomQABridge = [];
        globalThis.addEventListener('message', ({ data }) => {
            if (data?.channel === 'bloom.community.lifecycle') globalThis.bloomQABridge.push(data);
        });
    });
    let standalone = await page.context().newPage();
    await standalone.goto(soulmori + '?bloomCommunity=2');
    await standalone.locator('[data-play]').waitFor();
    assert.equal(await standalone.locator('[data-community-return]').count(), 0);
    const standaloneSave = () =>
        standalone.evaluate(async () => {
            const { createProgressSave } =
                await import('/bloom-soulmori/src/progression/storage.js');
            const save = createProgressSave(() => 1);
            await save.load();
            const record = JSON.stringify(save.data);
            save.dispose();
            return record;
        });
    const before = JSON.parse(await standaloneSave());
    await standalone.close();
    await page.bringToFront();

    await page.goto(address + '?debug=1');
    const readyVillage = () =>
        page.waitForFunction(() => {
            const dataset = globalThis.document.documentElement.dataset;
            return dataset.scene === 'village' && JSON.parse(dataset.renderStats ?? '{}').tick > 0;
        });
    await readyVillage();
    await page.locator('#action').click();
    await page.getByText('파티 2명 · AI 동료').waitFor();

    const game = page.frameLocator('#game iframe');
    await enterHall(page);
    const openPad = async (id) => {
        await choosePad(page, id);
        await page.locator('#game[data-action="' + id + '"][data-bridge=ready]').waitFor();
    };
    const closePanel = async () => {
        await page.locator('#panelClose').click();
        await verifyHallReturn(page);
    };
    await openPad('help');
    await game.locator('.shrine-guide').waitFor();
    await closePanel();
    await openPad('showcase');
    await game.locator('[data-demo="3"]').click();
    await game.locator('[data-demo="3"][aria-pressed=true]').waitFor();
    await closePanel();
    await openPad('equipment');
    await game.locator('.gear-route').waitFor();

    // A short bag must not swallow input intended for the outer equipment page.
    const content = game.locator('#app-content');
    const bag = game.locator('.gear-bag-scroll');
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    for (const [width, height] of [
        [1100, 480],
        [360, 640],
        [640, 360],
        [360, 640],
    ]) {
        await page.setViewportSize({ width, height });
        const frame = await page.locator('#game iframe').elementHandle();
        const doc = await frame.contentFrame();
        await doc.waitForFunction(() => {
            const n = globalThis.document.getElementById('app-content');
            return n.scrollHeight > n.clientHeight;
        });
        await content.evaluate((n) => {
            n.scrollTop = 0;
        });
        // On short landscape screens the bag starts below the fold. Reveal
        // only its top so the gesture still has to scroll the outer page.
        await bag.evaluate((n) => {
            const outer = globalThis.document.getElementById('app-content');
            const delta = n.getBoundingClientRect().top - outer.getBoundingClientRect().bottom + 28;
            if (delta > 0) outer.scrollTop = delta;
        });
        const area = await content.boundingBox(),
            box = await bag.boundingBox();
        const x = box.x + box.width / 2,
            y = Math.min(area.y + area.height - 10, box.y + box.height / 2);
        assert.ok(y >= box.y && y <= box.y + box.height);
        if (width > 760) {
            await page.mouse.move(x, y);
            await page.mouse.wheel(0, 480);
        } else {
            const swipe = (type, touchPoints) =>
                cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
            await swipe('touchStart', [{ x, y, id: 1 }]);
            for (let j = 1; j <= 7; j++) await swipe('touchMove', [{ x, y: y - j * 20, id: 1 }]);
            await swipe('touchEnd', []);
        }
        await doc.waitForFunction(
            () => {
                const n = globalThis.document.getElementById('app-content');
                return n.scrollTop > 0 && n.scrollTop + n.clientHeight >= n.scrollHeight - 1;
            },
            null,
            { timeout: 3000 },
        );
    }

    console.log('PASS equipment scroll over the bag with desktop wheel and touch');

    // A same-origin sibling has the wrong Window identity, even with the correct IDs.
    await page.evaluate(() => {
        const connected = globalThis.bloomQABridge.findLast((entry) => entry.type === 'connected');
        const sibling = globalThis.document.createElement('iframe');
        sibling.hidden = true;
        sibling.srcdoc =
            '<script>parent.postMessage(' +
            JSON.stringify({ ...connected, type: 'return' }) +
            ', location.ancestorOrigins[0]);</script>';
        globalThis.document.body.append(sibling);
    });
    await page.waitForFunction(() =>
        globalThis.bloomQABridge.some((entry) => entry.type === 'return'),
    );
    assert.equal(await page.locator('#game[data-bridge=ready]').count(), 1);

    await closePanel();
    // Portrait/landscape changes while the sheet is open must not offset the next tap.
    const pad = await page.evaluate(
        () =>
            JSON.parse(globalThis.document.documentElement.dataset.renderStats).pads.find(
                (p) => p.id === 'help',
            ).screen,
    );
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: pad.x, y: pad.y, id: 1 }],
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await game.locator('.shrine-guide').waitFor();
    await closePanel();
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await page.setViewportSize({ width: 960, height: 540 });
    // Wait for a projected frame at the new width, not just the backing canvas resize.
    await page.waitForFunction(() => {
        const view = JSON.parse(globalThis.document.documentElement.dataset.renderStats);
        return (
            Math.abs(
                view.pads.find((p) => p.id === 'equipment').screen.x - globalThis.innerWidth / 2,
            ) < 1
        );
    });
    await openPad('solo');
    await game.locator('#raid-exit').waitFor({ timeout: 25000 });
    await page.locator('#game[data-bridge=ready]').waitFor();
    const raid = page
        .frames()
        .find((f) => /bloom-soulmori\/\?bloomCommunity=2#\/raid\//.test(f.url()));
    assert.ok(raid, 'existing raid route did not start');
    const run = await raid.evaluate(async () => {
        const { createProgressSave } = await import('/bloom-soulmori/src/progression/storage.js');
        const save = createProgressSave(() => 1);
        await save.load();
        const run = save.data.run;
        save.dispose();
        return run;
    });
    assert.equal(run.mode, 'local');
    await game.locator('#canvas-container canvas').waitFor({ timeout: 30000 });
    const timer = await game.locator('#raid-timer').textContent();
    await raid.waitForFunction(
        (time) => globalThis.document.getElementById('raid-timer').textContent !== time,
        timer,
        { timeout: 45000 },
    );
    assert.deepEqual(requests, []);
    page.once('dialog', (dialog) => dialog.accept());
    await game.getByRole('button', { name: '마을로 돌아가기' }).click();
    await verifyHallReturn(page);
    // The relay is deliberately blocked. Multiplayer must not create a local run.
    await openPad('multi');
    await game.locator('[data-recovery-back]').click();
    await verifyHallReturn(page);
    await leaveHall(page, true);
    await verifyReturn(page);
    await page.getByText('파티 2명 · AI 동료').waitFor();
    const launches = await page.evaluate(() =>
        globalThis.bloomQABridge.filter((x) => x.type === 'connected'),
    );
    assert.equal(new Set(launches.map((x) => x.launchId)).size, 6);
    standalone = await page.context().newPage();
    await standalone.goto(soulmori);
    await standalone.locator('[data-play]').waitFor();
    const after = JSON.parse(await standaloneSave());
    assert.equal(after.run, null);
    assert.equal(after.lastResult.id, run.id);
    assert.equal(after.lastResult.status, 'abandoned');
    assert.deepEqual(after.clears, before.clears);
    assert.deepEqual(errors, []);
    console.log(
        'PASS three panels, wrong sender ignored, direct local raid, shared settlement, party restored, no solo relay requests, offline multi rejected',
    );
} finally {
    await browser.close();
}
