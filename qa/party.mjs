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

async function party(peer, partner) {
    await peer.page.waitForFunction(
        (id) => {
            const data = JSON.parse(
                globalThis.document.documentElement.dataset.renderStats ?? '{}',
            );
            return data.mesh?.partner === id && data.mesh?.openCount === 1;
        },
        partner.id,
        { timeout: 15000 },
    );
}
async function hold(first, second) {
    await first.page.waitForFunction((id) => {
        const data = JSON.parse(globalThis.document.documentElement.dataset.renderStats ?? '{}');
        return data.mesh?.openCount === 1 && data.residents.some((r) => r.id === id);
    }, second.id);
    const target = (await readStats(first.page)).residents.find((r) => r.id === second.id);
    await first.page.mouse.click(target.x, target.y);
    await second.page.locator('#action', { hasText: '수락' }).click({ timeout: 5000 });
    await Promise.all([party(first, second), party(second, first)]);
}

async function ready({ page, channels }) {
    const frame = page.locator('#game[data-action=multi][data-bridge=ready] iframe');
    await frame.waitFor({ timeout: 50000 });
    assert.equal(channels.length, 1, 'One reserved game socket per player');
    assert.match(channels[0], /^mesh-raid-1-/);
    return frame;
}

async function sameRaid(peers) {
    const frames = await Promise.all(peers.map(ready));
    assert.equal(peers[0].channels[0], peers[1].channels[0]);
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
    assert.equal(new Set(ids).size, 2);
    for (let i = 0; i < 4; i++) {
        const tick =
            Math.max(
                ...(await Promise.all(
                    frames.map((f) =>
                        f.evaluate((el) => el.contentWindow.__soulmoriWorkerView.confirmedTick),
                    ),
                )),
            ) + 30;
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
            console.log('Both confirmed the same raid roster', peers[0].channels[0], tick);
            return;
        }
    }
    throw Error('No common confirmed game checkpoint');
}

async function exit({ page }, room) {
    page.once('dialog', (d) => d.accept());
    await page
        .frameLocator('#game iframe')
        .getByRole('button', { name: '마을로 돌아가기' })
        .click();
    await page.waitForFunction(() => {
        const data = globalThis.document.documentElement.dataset;
        return data.scene === 'village' && JSON.parse(data.renderStats ?? '{}').tick > 1;
    });
    assert.equal((await readStats(page)).room, room);
    if (room) await leaveHall(page);
}

try {
    const a = await join();
    const b = await join();
    await hold(a, b);
    // The player who accepted the handhold can also initiate travel.
    const { portal } = await readStats(b.page);
    await b.page.mouse.click(portal.x, portal.y);
    await waitRoom(b.page, 'soulmori');
    await waitStandby(b.page);
    const alone = await readStats(a.page);
    assert.equal(alone.room, null);
    assert.equal(alone.mesh.partner, b.id);
    assert.deepEqual(a.channels, []);
    assert.deepEqual(b.channels, []);
    await choosePad(b.page, 'multi');
    // No further interaction on either device until both are playing.
    await sameRaid([a, b]);
    await Promise.all([exit(a, null), exit(b, 'soulmori')]);
    await Promise.all([party(a, b), party(b, a)]);
    await a.page.locator('#action', { hasText: '손 놓기' }).click();
    for (const { page } of [a, b])
        await page.waitForFunction(
            () =>
                JSON.parse(globalThis.document.documentElement.dataset.renderStats ?? '{}').mesh
                    ?.partner === null,
        );
    assert.deepEqual(errors, []);
    console.log('Joint entry without prompt, return with party intact and release passed');
} finally {
    await browser.close();
    server.close();
}
