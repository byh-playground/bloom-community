import assert from 'node:assert/strict';
import { playPair } from './duel-flow.mjs';

async function takraw(players) {
    const sides = await Promise.all(
        players.map(async ({ page }) => {
            await page.waitForFunction(() => {
                const state = globalThis.document
                    .querySelector('#game iframe')
                    .contentWindow.__takraw?.diagnostics();
                return (
                    state?.mode === 'online' &&
                    state.network.ready &&
                    state.network.count === 2 &&
                    state.tick > 0
                );
            });
            return page.evaluate(() => {
                const d = globalThis.document
                    .querySelector('#game iframe')
                    .contentWindow.__takraw.diagnostics();
                return { players: d.network.players, role: d.network.role };
            });
        }),
    );
    assert.deepEqual(sides[0].players.slice().sort(), sides[1].players.slice().sort());
    console.log('Two Takraw players in the same live session');
    await Promise.all(
        players.map(async ({ game }) => {
            await game.locator('#pause-button').click();
            await game.locator('[data-dialog-action=quit]').click();
        }),
    );
}

async function janggimori(players) {
    await Promise.all(
        players.map(async ({ game, page }) => {
            await game.locator('#gameScreen').waitFor();
            await game.locator('#augmentDialog').waitFor();
            await page.waitForFunction(() =>
                Boolean(
                    globalThis.document.querySelector('#game iframe').contentWindow.__game?.state
                        .online,
                ),
            );
        }),
    );
    const [first, second] = players;
    await first.game.locator('#augmentExit').click();
    await second.game.locator('#connectionExit').click();
}

// node qa/duel.mjs . ../bloom-soulmori/_site ../rally-community-sync/_site takraw ../bloom-takraw-community
const providers = { takraw, janggimori };
const id = process.argv[5];
assert.ok(Object.hasOwn(providers, id));
await playPair(id, '/bloom-' + id + '/', providers[id]);
