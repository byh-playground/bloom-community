import assert from 'node:assert/strict';
import { launch, listen, readStats, source } from './site.mjs';
import { choosePad, waitRoom, waitStandby } from './entry.mjs';

// Real game documents, Community control sockets, and native WebRTC.

async function join(browser, address, errors) {
    const page = await browser.newPage({
        locale: 'ko-KR',
        viewport: { width: 1100, height: 620 },
        serviceWorkers: 'block',
    });
    const sockets = [];
    const signals = new Set();
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('websocket', (socket) => {
        const url = new URL(socket.url());
        sockets.push(url.host + url.pathname);
        socket.on('framereceived', ({ payload }) => {
            if (typeof payload !== 'string') return;
            const frame = JSON.parse(payload);
            if (frame.type === 'game-signal') signals.add(frame.packet.message.type);
        });
    });
    await page.goto(address);
    await waitRoom(page, null);
    const { mesh } = await readStats(page);
    return { page, sockets, signals, id: mesh.you, game: page.frameLocator('#game iframe') };
}

async function enter(first, second, id, path, address) {
    await first.page.waitForFunction((id) => {
        const view = JSON.parse(globalThis.document.documentElement.dataset.renderStats ?? '{}');
        return view.mesh?.openCount === 1 && view.residents.some((r) => r.id === id);
    }, second.id);
    const target = (await readStats(first.page)).residents.find((r) => r.id === second.id);
    await first.page.mouse.click(target.x, target.y);
    await second.page.locator('#action', { hasText: '수락' }).click({ timeout: 7000 });
    for (const { page } of [first, second]) {
        await page.waitForFunction(() => {
            const view = JSON.parse(
                globalThis.document.documentElement.dataset.renderStats ?? '{}',
            );
            return view.mesh?.chain.length === 2 && view.handLinks === 1;
        });
    }
    const { page } = first;
    const { screen } = (await readStats(page)).buildings.find((b) => b.id === id);
    assert.ok(screen.x > 0 && screen.y > 0 && screen.x < 1100 && screen.y < 620);
    await page.mouse.click(screen.x, screen.y);
    const rooms = await Promise.all(
        [first, second].map(async (peer) => {
            await waitRoom(peer.page, id);
            await waitStandby(peer.page);
            const view = await readStats(peer.page);
            assert.equal(view.handLinks, 0);
            assert.deepEqual(view.hall.ready, []);
            assert.deepEqual(view.pads.map((p) => p.id).sort(), ['exit', 'ready', 'showcase']);
            assert.equal(
                new URL(await peer.page.locator('#game iframe').getAttribute('src'), address)
                    .pathname,
                path,
            );
            return view.hall.roomId;
        }),
    );
    assert.ok(rooms[0]);
    assert.equal(rooms[0], rooms[1]);
    return rooms[0];
}

async function duel(players) {
    const [first, second] = players;
    await choosePad(first.page, 'ready');
    await first.page.waitForFunction(
        () =>
            JSON.parse(globalThis.document.documentElement.dataset.renderStats).hall.ready
                .length === 1,
    );
    await choosePad(first.page, 'showcase');
    await first.page
        .locator('#game[data-action=showcase][data-bridge=ready] iframe')
        .waitFor({ timeout: 45000 });
    await first.game.locator('[data-community-showcase] iframe').waitFor();
    assert.deepEqual((await readStats(second.page)).hall.ready, []);
    await first.page.locator('#panelClose').click();
    await waitStandby(first.page);
    assert.equal(await first.game.locator('[data-community-showcase]').count(), 0);
    console.log('Showcase opened, cleared only its player’s readiness and released the preview');
    await Promise.all(players.map(({ page }) => choosePad(page, 'ready')));
    await Promise.all(
        players.map(async ({ page }) => {
            await page
                .locator('#game[data-action=online][data-bridge=ready] iframe')
                .waitFor({ timeout: 50000 });
        }),
    );
    for (const peer of players) assert.ok(peer.signals.has('offer') || peer.signals.has('answer'));
    console.log('Two players joined an isolated WebRTC match through their hall');
}

export async function returnToHall({ page }, id, roomId, remaining) {
    await waitRoom(page, id);
    await waitStandby(page);
    await page.waitForFunction(
        (count) =>
            JSON.parse(globalThis.document.documentElement.dataset.renderStats ?? '{}').hall
                ?.playing.length === count,
        remaining.length,
    );
    const { hall } = await readStats(page);
    assert.equal(hall.roomId, roomId);
    assert.deepEqual(hall.ready, []);
    assert.deepEqual(hall.playing, remaining);
    assert.equal(hall.members.length, 2);
}

export async function playPair(id, path, play) {
    const server = source();
    const address = await listen(server);
    const browser = await launch();
    const errors = [];
    try {
        const players = [
            await join(browser, address, errors),
            await join(browser, address, errors),
        ];
        const roomId = await enter(...players, id, path, address);
        await duel(players);
        await play(players, roomId);
        for (const { page, sockets } of players) {
            assert.deepEqual(sockets, [new URL(address).host + '/multiplayer']);
            await returnToHall({ page }, id, roomId, []);
        }
        assert.deepEqual(errors, []);
        console.log(id, 'no public signal or queue, both back in the same unready hall');
    } finally {
        await browser.close();
        server.close();
    }
}
