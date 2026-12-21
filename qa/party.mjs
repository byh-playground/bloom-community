import assert from 'node:assert/strict';
import { launch, listen, readStats, source } from './site.mjs';
import { choosePad, leaveHall, waitRoom, waitStandby } from './entry.mjs';

// node qa/party.mjs . ../bloom-soulmori/_site
// Use real Community sockets, game documents and the local Soulmori Worker.
const server = source();
const address = await listen(server);
const browser = await launch();
const errors = [];
const health = 'http://127.0.0.1:8791/health';
const gamePath = '/bloom-soulmori/';

async function join() {
    const page = await browser.newPage({
        viewport: { width: 960, height: 540 },
        serviceWorkers: 'block',
    });
    const channels = [];
    const origin = new URL(address).origin;
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('websocket', (socket) => {
        const url = new URL(socket.url());
        if (url.port === '8791' && url.pathname === '/multiplayer')
            channels.push(url.searchParams.get('partyChannel'));
    });
    // Preserve the original page and game resources. Only point the game at
    // the local relay and enable its localhost-only Worker checkpoint reader.
    await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.origin === new URL(health).origin) return route.continue();
        if (url.origin !== origin) return route.abort();
        if (url.pathname !== gamePath || !url.searchParams.has('bloomCommunity'))
            return route.continue();
        url.searchParams.set('relay', health);
        url.searchParams.set('debug', '1');
        await route.fulfill({ status: 302, headers: { Location: url.href } });
    });
    await page.goto(address);
    await waitRoom(page, null);
    const { mesh } = await readStats(page);
    return { page, channels, id: mesh.you };
}

async function hold(first, second, expected) {
    await first.page.waitForFunction((id) => {
        const view = JSON.parse(globalThis.document.documentElement.dataset.renderStats ?? '{}');
        return view.mesh?.openCount > 0 && view.residents.some((r) => r.id === id);
    }, second.id);
    const target = (await readStats(first.page)).residents.find((r) => r.id === second.id);
    await first.page.mouse.click(target.x, target.y);
    await second.page.locator('#action', { hasText: '수락' }).click({ timeout: 7000 });
    await Promise.all(
        expected.map(({ page }) =>
            page.waitForFunction((size) => {
                const view = JSON.parse(
                    globalThis.document.documentElement.dataset.renderStats ?? '{}',
                );
                return view.mesh?.chain.length === size && view.handLinks === size - 1;
            }, expected.length),
        ),
    );
    const ids = expected.map((p) => p.id);
    for (const { page } of expected) {
        const chain = (await readStats(page)).mesh.chain;
        assert.deepEqual(chain[0] === ids[0] ? chain : chain.reverse(), ids);
    }
}

async function allReadyStates(peers, ready, starting = false) {
    const ids = ready.map((p) => p.id).sort();
    await Promise.all(
        peers.map(async ({ page, id }) => {
            await page.waitForFunction(
                ({ ids, starting }) => {
                    const view = JSON.parse(
                        globalThis.document.documentElement.dataset.renderStats ?? '{}',
                    );
                    const h = view.hall;
                    return (
                        h &&
                        h.ready.length === ids.length &&
                        ids.every((id) => h.ready.includes(id)) &&
                        (h.remainingMs !== null) === starting &&
                        view.readyLabel === (ids.includes(h.you) ? '준비 취소' : '준비하기')
                    );
                },
                { ids, starting },
                { timeout: 12000 },
            );
            const view = await readStats(page);
            assert.equal(view.hall.you, id);
            if (ids.includes(id)) assert.ok(view.readyChecks >= 1);
            if (starting) assert.ok(view.hall.remainingMs > 0 && view.hall.remainingMs <= 3000);
        }),
    );
}

async function stepOff({ page }) {
    await page.keyboard.down('s');
    try {
        await page.waitForFunction(
            () => {
                const { player, pads } = JSON.parse(
                    globalThis.document.documentElement.dataset.renderStats,
                );
                const pad = pads.find((p) => p.id === 'ready');
                return player.y > pad.y + 35;
            },
            null,
            { timeout: 3500 },
        );
    } finally {
        await page.keyboard.up('s');
    }
    await page.waitForFunction(
        () => JSON.parse(globalThis.document.documentElement.dataset.renderStats).player.dy === 0,
    );
}

async function enterTogether(peers) {
    const initiator = peers[1];
    const { portal } = await readStats(initiator.page);
    await initiator.page.mouse.click(portal.x, portal.y);
    const rooms = await Promise.all(
        peers.map(async ({ page, channels }) => {
            await waitRoom(page, 'soulmori');
            await waitStandby(page);
            const view = await readStats(page);
            assert.deepEqual(view.pads.map((p) => p.id).sort(), [
                'equipment',
                'exit',
                'ready',
                'showcase',
            ]);
            assert.deepEqual([...view.hall.members].sort(), peers.map((p) => p.id).sort());
            assert.equal(view.handLinks, 0);
            assert.deepEqual(channels, []);
            return view.hall.roomId;
        }),
    );
    assert.ok(rooms[0] && rooms.every((id) => id === rooms[0]));
    await allReadyStates(peers, []);
    return rooms[0];
}

async function prepare(peers) {
    const [a, b, c] = peers;
    await choosePad(a.page, 'ready');
    await allReadyStates(peers, [a]);
    const { tick } = await readStats(a.page);
    // Tapping the occupied pad and staying for multiple entry durations cannot retrigger.
    await choosePad(a.page, 'ready');
    await a.page.waitForFunction(
        (t) => JSON.parse(globalThis.document.documentElement.dataset.renderStats).tick > t + 15,
        tick,
    );
    await allReadyStates(peers, [a]);
    await choosePad(a.page, 'equipment');
    await a.page.locator('#game[data-action=equipment][data-bridge=ready] iframe').waitFor();
    await allReadyStates([b, c], []);
    await a.page.locator('#panelClose').click();
    await waitStandby(a.page);
    await allReadyStates(peers, []);
    await choosePad(a.page, 'ready');
    await allReadyStates(peers, [a]);
    await stepOff(a);
    await allReadyStates(peers, [a]);
    await choosePad(b.page, 'ready');
    await allReadyStates(peers, [a, b]);
    await choosePad(c.page, 'ready');
    await allReadyStates(peers, peers, true);
    await choosePad(a.page, 'ready');
    await allReadyStates(peers, [b, c]);
    await stepOff(a);
    // Wait past the first countdown before rearming.
    const paused = await readStats(b.page);
    await b.page.waitForFunction(
        (t) =>
            JSON.parse(globalThis.document.documentElement.dataset.renderStats ?? '{}').tick >=
            t + 65,
        paused.tick,
        { timeout: 10000 },
    );
    await allReadyStates(peers, [b, c]);
    for (const p of peers) assert.deepEqual(p.channels, []);
    console.log(
        'Chain dissolved on entry, local pad toggle, equipment reset and countdown cancellation passed',
    );
    await choosePad(a.page, 'ready');
}
async function ready({ page, channels }) {
    const frame = page.locator('#game[data-action=multi][data-bridge=ready] iframe');
    await frame.waitFor({ timeout: 50000 });
    assert.equal(channels.length, 1, 'One reserved game socket per player');
    assert.match(channels[0], /^mesh-private-1-[0-9a-f-]{36}$/);
    return frame;
}

async function sameRaid(peers) {
    const frames = await Promise.all(peers.map(ready));
    assert.equal(new Set(peers.map((p) => p.channels[0])).size, 1);
    const players = await Promise.all(
        frames.map((f) =>
            f.evaluate((el) => {
                const worker = el.contentWindow.__soulmoriWorkerView;
                return { id: worker.playerId, tick: worker.confirmedTick };
            }),
        ),
    );
    const ids = players.map((p) => p.id).sort();
    assert.ok(ids.every(Boolean));
    assert.equal(new Set(ids).size, peers.length);
    for (let i = 0; i < 4; i++) {
        const target =
            Math.max(
                ...(await Promise.all(
                    frames.map((f) =>
                        f.evaluate((el) => el.contentWindow.__soulmoriWorkerView.confirmedTick),
                    ),
                )),
            ) + 30;
        const tick = target + (target % 2); // Snapshots are retained at two-tick intervals.
        const rosters = await Promise.all(
            frames.map((f) =>
                f.evaluate(async (el, t) => {
                    const row = await el.contentWindow.__soulmoriWorkerView.capture(t);
                    return row?.state.players.map((p) => p.id).sort();
                }, tick),
            ),
        );
        for (const roster of rosters) if (roster) assert.deepEqual(roster, ids);
        if (rosters.every(Boolean)) {
            console.log(
                'All three confirmed the same private raid roster',
                peers[0].channels[0],
                tick,
            );
            return;
        }
    }
    throw Error('No common confirmed game checkpoint');
}

async function exit({ page }, roomId) {
    page.once('dialog', (d) => d.accept());
    await page
        .frameLocator('#game iframe')
        .getByRole('button', { name: '마을로 돌아가기' })
        .click();
    await waitRoom(page, 'soulmori');
    await waitStandby(page);
    const view = await readStats(page);
    assert.equal(view.hall.roomId, roomId);
    assert.equal(view.handLinks, 0);
}

try {
    const a = await join();
    const b = await join();
    await hold(a, b, [a, b]);
    const c = await join();
    const peers = [a, b, c];
    await hold(b, c, peers);
    const roomId = await enterTogether(peers);
    await prepare(peers);
    await sameRaid(peers);
    await Promise.all(peers.map((p) => exit(p, roomId)));
    await allReadyStates(peers, []);
    for (const { page } of peers) assert.deepEqual((await readStats(page)).hall.playing, []);
    await Promise.all(peers.map(({ page }) => leaveHall(page)));
    for (const { page, id } of peers) assert.deepEqual((await readStats(page)).mesh.chain, [id]);
    assert.deepEqual(errors, []);
    console.log(
        'Private three-player raid returned to the same all-unready hall, then individual exit',
    );
} finally {
    await browser.close();
    server.close();
}
