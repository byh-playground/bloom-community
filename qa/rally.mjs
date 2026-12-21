import assert from 'node:assert/strict';
import { playPair, returnToHall } from './duel-flow.mjs';

// node qa/rally.mjs . ../bloom-soulmori/_site ../rally-community/_site
await playPair('rally', '/rally-frontier/', async (players, roomId) => {
    await Promise.all(players.map(({ game }) => game.locator('#matchMenuBtnGame').waitFor()));
    const [first, second] = players;
    first.page.once('dialog', (d) => d.accept());
    await first.game.locator('#matchMenuBtnGame').click();
    await first.game.locator('#matchMenuSurrenderBtn').click();
    await Promise.all(players.map(({ game }) => game.locator('#resultTitle').waitFor()));
    assert.equal((await first.game.locator('#resultTitle').innerText()).trim(), '패배');
    assert.equal((await second.game.locator('#resultTitle').innerText()).trim(), '승리');
    await exit(first);
    await returnToHall(first, 'rally', roomId, [second.id]);
    assert.equal((await second.game.locator('#resultTitle').innerText()).trim(), '승리');
    await exit(second);
});
async function exit({ game }) {
    const button = game.locator('#resultTitleBtn');
    await button.waitFor();
    assert.equal((await button.innerText()).trim(), '대기방으로');
    await button.click({ timeout: 7000 });
}
