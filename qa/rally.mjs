import assert from 'node:assert/strict';
import { launch, listen, readStats, source } from './site.mjs';
import { choosePad, waitRoom, waitStandby } from './entry.mjs';

// node qa/rally.mjs . ../bloom-soulmori/_site ../rally-community/_site
// Real game documents, Community control sockets, and native WebRTC.
const server = source();
const address = await listen(server);
const browser = await launch();
const errors = [];

async function join() {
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

async function enter(first, second) {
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
    const { screen } = (await readStats(page)).buildings.find((b) => b.id === 'rally');
    assert.ok(screen.x > 0 && screen.y > 0 && screen.x < 1100 && screen.y < 620);
    await page.mouse.click(screen.x, screen.y);
    const rooms = await Promise.all(
        [first, second].map(async (peer) => {
            await waitRoom(peer.page, 'rally');
            await waitStandby(peer.page);
            const view = await readStats(peer.page);
            assert.equal(view.handLinks, 0);
            assert.deepEqual(view.hall.ready, []);
            assert.deepEqual(view.pads.map((p) => p.id).sort(), ['exit', 'ready']);
            assert.equal(
                new URL(await peer.page.locator('#game iframe').getAttribute('src'), address)
                    .pathname,
                '/rally-frontier/',
            );
            return view.hall.roomId;
        }),
    );
    assert.ok(rooms[0]);
    assert.equal(rooms[0], rooms[1]);
    return rooms[0];
}

async function duel(players) {
    await Promise.all(players.map(({ page }) => choosePad(page, 'ready')));
    await Promise.all(
        players.map(async ({ page, game }) => {
            await page
                .locator('#game[data-action=online][data-bridge=ready] iframe')
                .waitFor({ timeout: 50000 });
            await game.locator('#matchMenuBtnGame').waitFor();
        }),
    );
    for (const peer of players) assert.ok(peer.signals.has('offer') || peer.signals.has('answer'));
    console.log('Two players joined an isolated WebRTC match through their hall');
    const [first, second] = players;
    first.page.once('dialog', (d) => d.accept());
    await first.game.locator('#matchMenuBtnGame').click();
    await first.game.locator('#matchMenuSurrenderBtn').click();
    await Promise.all(players.map(({ game }) => game.locator('#resultTitle').waitFor()));
    assert.equal((await first.game.locator('#resultTitle').innerText()).trim(), '패배');
    assert.equal((await second.game.locator('#resultTitle').innerText()).trim(), '승리');
}

async function returnToHall({ page, game }, roomId, remaining) {
    const button = game.locator('#resultTitleBtn');
    await button.waitFor();
    assert.equal((await button.innerText()).trim(), '대기방으로');
    await button.click({ timeout: 7000 });
    await waitRoom(page, 'rally');
    await waitStandby(page);
    await page.waitForFunction((count) => {
        const view = JSON.parse(globalThis.document.documentElement.dataset.renderStats ?? '{}');
        return view.hall?.playing.length === count;
    }, remaining.length);
    const { hall } = await readStats(page);
    assert.equal(hall.roomId, roomId);
    assert.deepEqual(hall.ready, []);
    assert.deepEqual(hall.playing, remaining);
    assert.equal(hall.members.length, 2);
}

try {
    const players = [await join(), await join()];
    const roomId = await enter(...players);
    await duel(players);
    const [first, second] = players;
    await returnToHall(first, roomId, [second.id]);
    assert.equal((await second.game.locator('#resultTitle').innerText()).trim(), '승리');
    await returnToHall(second, roomId, []);
    await first.page.waitForFunction(
        () =>
            JSON.parse(globalThis.document.documentElement.dataset.renderStats ?? '{}').hall
                ?.playing.length === 0,
    );
    for (const { sockets } of players)
        assert.deepEqual(sockets, [new URL(address).host + '/multiplayer']);
    assert.deepEqual(errors, []);
    console.log(
        'Opposite surrender results, no matchmaking or public signal sockets, both back in the same unready hall',
    );
} finally {
    await browser.close();
    server.close();
}
