import {
    approachDoor,
    leaveDoor,
    enterHall,
    choosePad,
    verifyHallReturn,
    leaveHall,
    resetCamera,
    verifyReturn,
} from './entry.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const root = resolve(process.argv[2] ?? '.');
const provider = resolve(process.argv[3] ?? '../bloom-soulmori');
await readFile(resolve(provider, 'community/hd.json'));
const headers = {
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.html': 'text/html',
    '.png': 'image/png',
    '.tmj': 'application/json',
    '.tsj': 'application/json',
    '.json': 'application/json',
};
const source = (isolated) =>
    createServer(async (request, response) => {
        try {
            let path = new URL(request.url, 'http://localhost').pathname;
            if (path === '/') path = '/index.html';
            const building = path.startsWith('/bloom-soulmori/community/');
            const folder = building ? resolve(provider, 'community') : root;
            const file = resolve(
                folder,
                building ? path.slice('/bloom-soulmori/community/'.length) : '.' + path,
            );
            if (!file.startsWith(folder + sep)) throw new Error('not found');
            if (isolated) {
                response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
                response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
            }
            response.setHeader(
                'Content-Type',
                headers[path.slice(path.lastIndexOf('.'))] ?? 'application/octet-stream',
            );
            response.end(await readFile(file));
        } catch {
            response.writeHead(404).end();
        }
    });
const servers = [source(false), source(true)];
const addresses = await Promise.all(
    servers.map(
        (server) =>
            new Promise((resolveAddress) =>
                server.listen(0, '127.0.0.1', () =>
                    resolveAddress('http://127.0.0.1:' + server.address().port + '/?debug=1'),
                ),
            ),
    ),
);
const browser = await chromium.launch({
    executablePath: process.env.COMMUNITY_QA_BROWSER || undefined,
    args: ['--enable-unsafe-swiftshader'],
});
const readStats = (page) =>
    page.evaluate(() =>
        JSON.parse(globalThis.document.documentElement.dataset.renderStats ?? '{}'),
    );
const ready = (page, mode) =>
    page.waitForFunction((selected) => {
        const data = globalThis.document.documentElement.dataset;
        return data.simulationMode === selected && JSON.parse(data.renderStats ?? '{}').tick >= 10;
    }, mode);
const changed = (page, { x = 0, y = 0, dx, dy }) =>
    page.waitForFunction(
        ({ x, y, dx, dy }) => {
            const { player } = JSON.parse(
                globalThis.document.documentElement.dataset.renderStats ?? '{}',
            );
            return (
                player &&
                player.x > x &&
                player.y > y &&
                (dx === undefined || Math.abs(player.dx - dx) < 0.001) &&
                (dy === undefined || Math.abs(player.dy - dy) < 0.001)
            );
        },
        { x, y, dx, dy },
    );
async function verifyHint(p) {
    const hint = p.locator('#entryHint');
    await hint.waitFor();
    assert.match(await hint.textContent(), /소울모리/);
    assert.equal(await p.locator('#entryProgress').isVisible(), false);
    await hint.waitFor({ state: 'hidden', timeout: 4500 });
    assert.equal(await p.locator('#game iframe').count(), 0);
}

async function turnCamera(p, key) {
    const { cameraYaw } = await readStats(p);
    await p.keyboard.down(key);
    await p.waitForFunction(
        ({ cameraYaw, sign }) => {
            const next = JSON.parse(globalThis.document.documentElement.dataset.renderStats);
            return sign * (next.cameraYaw - cameraYaw) > 0.12;
        },
        { cameraYaw, sign: key === 'q' ? 1 : -1 },
    );
    await p.keyboard.up(key);
}

async function desktop(address, mode) {
    const preview = new URL('/bloom-soulmori/?bloomCommunity=2', address).href;
    const p = await browser.newPage({ viewport: { width: 960, height: 540 } });
    const workers = [];
    const errors = [];
    p.on('worker', (worker) => workers.push(worker));
    p.on('pageerror', (error) => errors.push(error.message));
    // Only the other product's HTTP response is a fixture. Village buttons,
    // worker lifetimes and iframe creation/destruction use their real paths.
    await p.route(preview, (route) =>
        route.fulfill({
            contentType: 'text/html',
            headers: {
                'Cross-Origin-Embedder-Policy': 'require-corp',
                'Cross-Origin-Resource-Policy': 'cross-origin',
            },
            body: `<!doctype html><title>Portal lifecycle fixture</title><button id="fixture-return">마을로</button>
                <script type="module">
                    import {joinCommunity} from '/src/integration/bridge.js';
                    const connection = await joinCommunity({actions:[{id:'equipment',surface:'panel'},{id:'solo',surface:'game'},{id:'multi',surface:'game'}]});
                    const button = document.getElementById('fixture-return');
                    button.dataset.action = connection.action;
                    button.dataset.surface = connection.surface;
                    button.onclick = connection.requestReturn;
                    connection.onClose(connection.requestReturn);
                    connection.ready();
                </script>`,
        }),
    );
    await p.goto(address);
    await ready(p, mode);
    assert.equal(await p.evaluate(() => globalThis.crossOriginIsolated), mode === 'shared');
    assert.equal(workers.length, 1);
    const base = await readStats(p);
    assert.equal(typeof base.occluded, 'boolean');
    assert.equal(base.mascotInstances, 4);
    assert.equal(base.localPointer, 'cursor');
    assert.equal(base.textureUploads, 0);
    await turnCamera(p, 'q');
    const turned = await readStats(p);
    assert.ok(Math.abs(turned.portal.x - base.portal.x) > 1);
    await p.mouse.click(turned.portal.x, turned.portal.y);
    await verifyHint(p);
    await turnCamera(p, 'e');
    await resetCamera(p);
    await p.keyboard.down('d');
    await changed(p, { x: base.player.x + 15, dx: 1 });
    await p.evaluate(() => globalThis.dispatchEvent(new Event('blur')));
    await changed(p, { dx: 0, dy: 0 });
    await p.keyboard.up('d');
    const released = await readStats(p);
    await p.waitForFunction(
        (t) => JSON.parse(globalThis.document.documentElement.dataset.renderStats).tick > t + 4,
        released.tick,
    );
    assert.equal((await readStats(p)).player.x, released.player.x);
    // Disabled portal, pointer drag over the active portal, and hint expiry.
    const { portal, elsewhere } = await readStats(p);
    await p.mouse.click(elsewhere.x, elsewhere.y);
    await p.mouse.move(portal.x, portal.y);
    await p.mouse.down();
    await p.mouse.move(portal.x + 54, portal.y + 33, { steps: 4 });
    await p.mouse.up();
    await p.waitForFunction(
        (t) => JSON.parse(globalThis.document.documentElement.dataset.renderStats).tick > t + 4,
        released.tick,
    );
    assert.equal(await p.locator('#entryHint').isVisible(), false);
    await p.mouse.click(portal.x, portal.y);
    await verifyHint(p);
    assert.equal(await p.locator('#entryHint').isVisible(), false);
    await p.locator('#action').dblclick();
    await p.getByText('파티 2명 · AI 동료').waitFor({ timeout: 4000 });
    await p.waitForFunction(
        () => {
            const { player, teammate, audio, feedback } = JSON.parse(
                globalThis.document.documentElement.dataset.renderStats,
            );
            return (
                teammate &&
                Math.abs(teammate.x - (player.x - player.fy * 29.4)) < 10 &&
                Math.abs(teammate.y - (player.y + player.fx * 29.4)) < 10 &&
                audio === 'running' &&
                feedback.join === 1 &&
                feedback.gate >= 1
            );
        },
        null,
        { timeout: 4500 },
    );
    const fixture = async (action, surface) => {
        const frame = p.locator('#game[data-surface=' + surface + '] iframe');
        await frame.waitFor({ timeout: 10000 });
        assert.equal(await frame.getAttribute('src'), preview);
        const button = p.frameLocator('#game iframe').locator('#fixture-return');
        await button.waitFor();
        await p.locator('#game[data-bridge=ready]').waitFor();
        assert.equal(await button.getAttribute('data-action'), action);
        assert.equal(await button.getAttribute('data-surface'), surface);
        return button;
    };
    for (const action of ['solo', 'multi']) {
        await enterHall(p);
        await ready(p, mode);
        assert.equal(p.workers().length, 1);
        const hallWorker = p.workers()[0];
        if (action === 'solo') {
            const { player } = await readStats(p);
            await p.keyboard.down('d');
            await changed(p, { x: player.x + 8, dx: 1 });
            await p.keyboard.up('d');
            await changed(p, { dx: 0, dy: 0 });
            await choosePad(p, 'equipment');
            await fixture('equipment', 'panel');
            assert.equal(p.workers()[0], hallWorker);
            await p.locator('#panelClose').click();
            await verifyHallReturn(p);
            assert.equal(p.workers()[0], hallWorker);
        }
        await choosePad(p, action);
        const back = await fixture(action, 'game');
        assert.equal(p.workers().length, 0);
        assert.equal(await p.locator('html').getAttribute('data-scene'), 'game');
        await back.click();
        await verifyHallReturn(p);
        await ready(p, mode);
        assert.equal(p.workers().length, 1);
        assert.notEqual(p.workers()[0], hallWorker);
        await leaveHall(p, action === 'multi');
        await ready(p, mode);
        await p.getByText('파티 2명 · AI 동료').waitFor();
        assert.equal(await p.locator('iframe').count(), 0);
        assert.equal(p.workers().length, 1);
        await verifyReturn(p);
    }
    await p.locator('#action').click();
    await p.getByText('혼자 · AI 주민 3명').waitFor();
    assert.deepEqual(errors, []);
    assert.equal(workers.length, 7);
    console.log(
        mode +
            ': WASD/blur, entry hint, door rearm, party, equipment panel, solo/multi, hall exit pad and button, Q/E/R and projected building pick, 0 hot texture uploads',
    );
    await p.close();
}
async function touch(address) {
    const p = await browser.newPage({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
        deviceScaleFactor: 1,
    });
    await p.goto(address);
    await ready(p, 'transfer');
    const cdp = await p.context().newCDPSession(p);
    const box = await p.locator('#stick').boundingBox();
    const point = { x: box.x + box.width / 2 + 34, y: box.y + box.height / 2, id: 1 };
    const start = await readStats(p);
    assert.equal(start.localPointer, 'hidden');
    const pointerState = (state) =>
        p.waitForFunction(
            (expected) =>
                JSON.parse(globalThis.document.documentElement.dataset.renderStats).localPointer ===
                expected,
            state,
            { timeout: 2000 },
        );
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    const cos = Math.cos(start.cameraYaw),
        sin = Math.sin(start.cameraYaw);
    await changed(p, { x: start.player.x + 12, dx: cos, dy: -sin });
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ ...point, x: point.x - 34, y: point.y + 34 }],
    });
    await changed(p, { y: start.player.y + 12, dx: sin, dy: cos });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await changed(p, { dx: 0, dy: 0 });
    assert.equal(await p.locator('#stick i').evaluate((n) => n.style.transform), '');
    const { portal } = await readStats(p);
    assert.equal((await readStats(p)).localPointer, 'hidden');
    await p.touchscreen.tap(45, 140); // Empty plaza, not an interaction target.
    await p.waitForTimeout(120);
    assert.equal((await readStats(p)).localPointer, 'hidden');
    await p.mouse.move(95, 130);
    await pointerState('cursor');
    const dragStart = { x: portal.x, y: portal.y, id: 2 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [dragStart] });
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ ...dragStart, x: dragStart.x - 48 }],
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await pointerState('hidden');
    await p.waitForFunction(
        (yaw) =>
            Math.abs(
                JSON.parse(globalThis.document.documentElement.dataset.renderStats).cameraYaw - yaw,
            ) > 0.15,
        start.cameraYaw,
    );
    assert.equal(await p.locator('#entryHint').isVisible(), false);
    // AI residents keep walking during the hybrid mouse and drag checks.
    const { residents } = await readStats(p);
    const resident = residents.find(({ x, y }) => x > 30 && x < 355 && y > 100 && y < 650);
    assert.ok(resident);
    await p.touchscreen.tap(resident.x, resident.y);
    await pointerState('tap');
    assert.equal((await readStats(p)).mascotInstances, 4);
    assert.equal((await readStats(p)).textureUploads, 0);
    await p.getByText('파티 2명 · AI 동료').waitFor();
    await pointerState('hidden');
    const gate = (await readStats(p)).portal;
    await p.touchscreen.tap(gate.x, gate.y);
    await pointerState('tap');
    await verifyHint(p);
    await pointerState('hidden');
    console.log(
        'mobile: joystick/cancel, no empty tap/drag marker, hybrid mouse, resident and portal tap feedback, expiry',
    );
    await p.close();
}
async function appearanceAndMotion(address) {
    // Lock automatic camera swings for this straight eastward traversal.
    // Otherwise the same screen-right input turns with the occlusion camera.
    const p = await browser.newPage({
        viewport: { width: 960, height: 540 },
        reducedMotion: 'reduce',
    });
    const errors = [];
    p.on('pageerror', (error) => errors.push(error.message));
    await p.goto(address);
    await ready(p, 'transfer');
    const initial = await readStats(p);
    assert.equal(initial.avatars.length, 4);
    assert.equal(new Set(initial.avatars).size, 4);
    await p.reload();
    await ready(p, 'transfer');
    assert.deepEqual((await readStats(p)).avatars, initial.avatars);
    await resetCamera(p);
    await p.keyboard.down('d');
    await p.waitForFunction(() => {
        const { avatarPose } = JSON.parse(globalThis.document.documentElement.dataset.renderStats);
        return avatarPose?.facing === 'right' && avatarPose.frame >= 0;
    });
    await p.waitForFunction(() => {
        const { player, avatarPose } = JSON.parse(
            globalThis.document.documentElement.dataset.renderStats,
        );
        return player.x >= 925 && player.dx === 1 && avatarPose.frame === -1;
    });
    await p.keyboard.up('d');
    await p.keyboard.down('w');
    await p.waitForFunction(() => {
        const { avatarPose } = JSON.parse(globalThis.document.documentElement.dataset.renderStats);
        return avatarPose?.facing === 'up' && avatarPose.frame >= 0;
    });
    await p.keyboard.up('w');
    await p.waitForFunction(() => {
        const { avatarPose } = JSON.parse(globalThis.document.documentElement.dataset.renderStats);
        return avatarPose?.frame === -1;
    });
    assert.deepEqual(errors, []);
    console.log(
        'avatars: four distinct recipes, reload stability, gait starts, wall stops, turns and rests',
    );
    await p.close();
}
async function buildingEntry(address) {
    const p = await browser.newPage({ viewport: { width: 960, height: 540 } });
    await p.goto(address);
    await ready(p, 'transfer');
    await approachDoor(p);
    await p.keyboard.up('w');
    await leaveDoor(p);
    const { tick } = await readStats(p);
    await p.waitForFunction(
        (t) =>
            JSON.parse(globalThis.document.documentElement.dataset.renderStats ?? '{}').tick >
            t + 24,
        tick,
        { timeout: 5000 },
    );
    assert.equal(await p.locator('#game iframe').count(), 0);
    assert.equal(await p.locator('#entryHint').isVisible(), false);
    assert.equal((await readStats(p)).room, null);
    await p.route('**/community/building.json', (route) =>
        route.fulfill({ status: 404, body: '' }),
    );
    await p.reload();
    await ready(p, 'transfer');
    assert.equal((await readStats(p)).portal, undefined);
    await p.locator('#action').click();
    await p.getByText('파티 2명 · AI 동료').waitFor();
    await p.close();
    console.log(
        '3D building: door entry, wall blocking, no repeated prompt, missing building isolated',
    );
}
async function startupFailure(address) {
    const p = await browser.newPage();
    await p.route('**/vendor/simulation-host-worker.js', (route) => route.abort());
    await p.goto(address);
    await p.locator('#retry').waitFor({ timeout: 9000 });
    assert.equal(await p.locator('html').getAttribute('data-simulation-mode'), null);
    await p.unroute('**/vendor/simulation-host-worker.js');
    await p.locator('#retry').click();
    await ready(p, 'transfer');
    console.log('worker startup failure: visible retry and recovery, no inline fallback');
    await p.close();
}
try {
    await desktop(addresses[0], 'transfer');
    await desktop(addresses[1], 'shared');
    await touch(addresses[0]);
    await appearanceAndMotion(addresses[0]);
    await buildingEntry(addresses[0]);
    await startupFailure(addresses[0]);
} finally {
    await browser.close();
    for (const server of servers) server.close();
}
