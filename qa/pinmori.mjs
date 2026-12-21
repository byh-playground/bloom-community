import assert from 'node:assert/strict';
import { launch, listen, readStats, source } from './site.mjs';
import { choosePad, waitRoom, waitStandby } from './entry.mjs';
import { returnToHall } from './duel-flow.mjs';

// Run the real Pinmori and Community clients against the local party Worker.
const server = source();
const address = await listen(server);
const browser = await launch();
const errors = [];
const relay = 'ws://127.0.0.1:8793/multiplayer';

async function join() {
    const page = await browser.newPage({
        locale: 'ko-KR',
        viewport: { width: 1100, height: 620 },
        serviceWorkers: 'block',
    });
    page.on('pageerror', (err) => errors.push(err.message));
    page.setDefaultTimeout(18000);
    await page.route('**/pinmori/?bloomCommunity=*', async (route) => {
        const url = new URL(route.request().url());
        url.searchParams.set('relay', relay);
        await route.fulfill({ status: 302, headers: { Location: url.href } });
    });
    await page.goto(address);
    await waitRoom(page, null);
    const { mesh } = await readStats(page);
    return { page, id: mesh.you, game: page.frameLocator('#game iframe') };
}

async function enter(first, second) {
    const { page } = first;
    await page.waitForFunction((id) => {
        const stats = JSON.parse(globalThis.document.documentElement.dataset.renderStats ?? '{}');
        return stats.mesh?.openCount === 1 && stats.residents.some((r) => r.id === id);
    }, second.id);
    const target = (await readStats(page)).residents.find((r) => r.id === second.id);
    await page.mouse.click(target.x, target.y);
    await second.page.locator('#action', { hasText: '수락' }).click();
    for (const peer of [first, second]) {
        await peer.page.waitForFunction(
            () =>
                JSON.parse(globalThis.document.documentElement.dataset.renderStats ?? '{}').mesh
                    ?.chain.length === 2,
        );
    }
    const building = () => readStats(page).then((v) => v.buildings.find((b) => b.id === 'pinmori'));
    let { screen } = await building();
    if (screen.x > 1010 || screen.y > 550) {
        await page.keyboard.down('d');
        try {
            await page.waitForFunction(
                () => {
                    const stats = JSON.parse(
                        globalThis.document.documentElement.dataset.renderStats,
                    );
                    const { screen } = stats.buildings.find((b) => b.id === 'pinmori');
                    return screen.x < 1000 && screen.y < 550;
                },
                null,
                { timeout: 6000 },
            );
        } finally {
            await page.keyboard.up('d');
        }
        await page.waitForFunction(
            () =>
                JSON.parse(globalThis.document.documentElement.dataset.renderStats).player.dx === 0,
        );
        ({ screen } = await building());
    }
    assert.ok(screen.x > 0 && screen.y > 0 && screen.x < 1100 && screen.y < 620);
    await page.mouse.click(screen.x, screen.y);
    const rooms = await Promise.all(
        [first, second].map(async (peer) => {
            await waitRoom(peer.page, 'pinmori');
            await waitStandby(peer.page);
            const view = await readStats(peer.page);
            assert.deepEqual(view.pads.map((p) => p.id).sort(), ['exit', 'ready', 'showcase']);
            assert.equal(view.handLinks, 0);
            assert.deepEqual(view.hall.ready, []);
            return view.hall.roomId;
        }),
    );
    assert.ok(rooms[0] && rooms[0] === rooms[1]);
    return rooms[0];
}
async function play({ page }) {
    await page
        .locator('#game[data-action=expedition][data-bridge=ready] iframe')
        .waitFor({ timeout: 50000 });
    const result = await page.waitForFunction(() => {
        const game = globalThis.document.querySelector('#game iframe').contentWindow.__pinVillage;
        const d = game?.diagnostics();
        if (
            d?.mode === 'multiplayer' &&
            d.multiplayerPlayers === 2 &&
            d.multiplayerNetwork?.channel &&
            game.connection().connected &&
            d.tick > 0
        )
            return {
                channel: d.multiplayerNetwork.channel,
                player: d.multiplayerLocalId,
                tick: d.tick,
            };
    });
    const row = await result.jsonValue();
    await page.waitForFunction(
        (tick) =>
            globalThis.document
                .querySelector('#game iframe')
                .contentWindow.__pinVillage.diagnostics().tick >
            tick + 5,
        row.tick,
    );
    return row;
}
async function exit(peer, roomId, remaining) {
    await peer.game.locator('#settings-button').click();
    await peer.game.locator('#menu-button').click();
    await returnToHall(peer, 'pinmori', roomId, remaining);
}

try {
    const players = [await join(), await join()];
    const [a, b] = players;
    const roomId = await enter(a, b);
    await choosePad(a.page, 'showcase');
    await a.page
        .locator('#game[data-action=showcase][data-bridge=ready] iframe')
        .waitFor({ timeout: 45000 });
    const scene = a.game.locator('[data-community-showcase] iframe');
    await scene.waitFor();
    const tick = await scene.evaluate(
        (frame) => frame.contentWindow.__pinVillage.diagnostics().tick,
    );
    await a.page.waitForFunction((t) => {
        const host = globalThis.document.querySelector('#game iframe').contentDocument;
        const game = host
            .querySelector('[data-community-showcase]')
            .firstElementChild.shadowRoot.querySelector('iframe').contentWindow;
        return game.__pinVillage.diagnostics().tick > t + 4;
    }, tick);
    await a.page.locator('#panelClose').click();
    await waitStandby(a.page);
    assert.equal(await scene.count(), 0);
    await Promise.all(players.map(({ page }) => choosePad(page, 'ready')));
    const [left, right] = await Promise.all(players.map(play));
    assert.match(left.channel, /^private-[a-f0-9-]{36}$/u);
    assert.equal(left.channel, right.channel);
    assert.ok(left.player && right.player && left.player !== right.player);
    console.log(
        'Private expedition: two distinct players on one advancing board',
        left.tick,
        right.tick,
    );
    await exit(a, roomId, [b.id]);
    await exit(b, roomId, []);
    await returnToHall(a, 'pinmori', roomId, []);
    assert.deepEqual(errors, []);
    console.log('Both returned to the same hall with readiness cleared');
} finally {
    await browser.close();
    server.close();
}
