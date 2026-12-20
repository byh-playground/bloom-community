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
    await standalone.goto(soulmori + '?bloomCommunity=1');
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
    const before = await standaloneSave();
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

    const gateway = async () => {
        const { portal } = await page.evaluate(() =>
            JSON.parse(globalThis.document.documentElement.dataset.renderStats),
        );
        await page.mouse.click(portal.x, portal.y);
        await page.locator('#enter').click();
    };
    const game = page.frameLocator('#game iframe');
    await gateway();
    await game.locator('[data-play]').waitFor({ state: 'attached' });
    await page.locator('#game[data-bridge=ready]').waitFor();
    assert.equal(await page.workers().length, 0);
    assert.equal(await game.locator('[data-community-return]').isVisible(), true);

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

    await game.locator('[data-play]').click();
    await game.locator('#raid-exit').waitFor({ timeout: 25000 });
    await page.locator('#game[data-bridge=ready]').waitFor();
    const raid = page
        .frames()
        .find((f) => /bloom-soulmori\/\?bloomCommunity=1#\/raid\//.test(f.url()));
    assert.ok(raid, 'existing raid route did not start');
    const mode = await raid.evaluate(
        () =>
            JSON.parse(
                globalThis.sessionStorage.getItem('bloom:soulmori:community-practice:progress'),
            ).run.mode,
    );
    assert.equal(mode, 'local');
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
    await readyVillage();
    await page.getByText('파티 2명 · AI 동료').waitFor();
    assert.equal(await page.locator('#game iframe').count(), 0);

    await gateway();
    await page.locator('#game[data-bridge=ready]').waitFor();
    await game.locator('[data-community-return]').click();
    await readyVillage();
    await page.getByText('파티 2명 · AI 동료').waitFor();
    const launches = await page.evaluate(() =>
        globalThis.bloomQABridge.filter((x) => x.type === 'connected'),
    );
    assert.equal(new Set(launches.map((x) => x.launchId)).size, 2);
    assert.ok(
        new Set(launches.filter((x) => x.launchId === launches[0].launchId).map((x) => x.bootId))
            .size >= 2,
    );
    standalone = await page.context().newPage();
    await standalone.goto(soulmori);
    await standalone.locator('[data-play]').waitFor();
    assert.equal(await standaloneSave(), before);
    assert.deepEqual(errors, []);
    console.log(
        'PASS standalone menu, wrong sender ignored, local raid progressed, in-game return, party restored, reentry, no relay requests',
    );
} finally {
    await browser.close();
}
