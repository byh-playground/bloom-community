import assert from 'node:assert/strict';

const stats = (p) =>
    p.evaluate(() => JSON.parse(globalThis.document.documentElement.dataset.renderStats));

export async function resetCamera(p) {
    await p.keyboard.press('r');
    await p.waitForFunction(
        () => JSON.parse(globalThis.document.documentElement.dataset.renderStats).cameraYaw === 0,
    );
}

export async function leaveDoor(p) {
    await resetCamera(p);
    await p.keyboard.down('s');
    await p.waitForFunction(() => {
        const { player, door } = JSON.parse(
            globalThis.document.documentElement.dataset.renderStats,
        );
        return player.y > door.y + door.height + 10;
    });
    await p.keyboard.up('s');
    await p.locator('#entryHint').waitFor({ state: 'hidden' });
}

// A returned party must stay put for longer than the 20-tick entry duration.
export async function verifyReturn(p) {
    const { tick, player, door } = await stats(p);
    assert.ok(player.y >= door.y && player.y < door.y + door.height);
    await p.waitForFunction(
        (t) =>
            JSON.parse(globalThis.document.documentElement.dataset.renderStats ?? '{}').tick >=
            t + 25,
        tick,
        { timeout: 5000 },
    );
    assert.equal(await p.locator('#game iframe').count(), 0);
    assert.equal(await p.locator('#entryProgress').isVisible(), false);
}

export async function approachDoor(p) {
    await resetCamera(p);
    const { door, player } = await stats(p);
    if (player.y < door.y + door.height) await leaveDoor(p);
    // Step towards the centre in short presses. A slow software renderer may
    // show a pose several ticks behind the worker when a key is released.
    const centre = door.x + door.width / 2;
    for (let i = 0; i < 8; i++) {
        const { player: pose, tick } = await stats(p);
        const delta = centre - pose.x;
        if (Math.abs(delta) < door.width / 2 - 2) break;
        await p.keyboard.press(delta > 0 ? 'd' : 'a', { delay: 85 });
        await p.waitForFunction(
            (t) => {
                const s = JSON.parse(globalThis.document.documentElement.dataset.renderStats);
                return s.tick >= t + 6 && s.player.dx === 0;
            },
            tick,
            { timeout: 3000 },
        );
    }
    const aligned = await stats(p);
    assert.ok(Math.abs(centre - aligned.player.x) < door.width / 2, JSON.stringify(aligned.player));
    await p.keyboard.down('w');
    await p.waitForFunction(
        () => {
            const meter = globalThis.document.getElementById('entryProgress');
            return meter.getClientRects().length && meter.value > 0 && meter.value < 1;
        },
        null,
        { timeout: 5000 },
    );
    const { player: atDoor } = await stats(p);
    assert.ok(atDoor.y >= door.y && atDoor.y < door.y + door.height);
    assert.match(await p.locator('#entryHint').textContent(), /소울모리/);
}

export async function enterGame(p) {
    await approachDoor(p);
    // Keep W pressed against the wall. The feet are stationary despite held input.
    await p.locator('#game iframe').waitFor({ timeout: 5000 });
    await p.keyboard.up('w');
}
