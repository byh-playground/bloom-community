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

// A returned party must stay put for longer than the entry duration.
export async function verifyReturn(p) {
    await waitRoom(p, null);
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

export async function approachDoor(p, name = '소울모리') {
    await resetCamera(p);
    const { door, player } = await stats(p);
    if (player.y < door.y + door.height) await leaveDoor(p);
    // Step towards the centre in short presses. A slow software renderer may
    // show a pose several ticks behind the worker when a key is released.
    const centre = door.x + door.width / 2;
    for (let i = 0; i < 24; i++) {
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
    assert.ok((await p.locator('#entryHint').textContent()).includes(name));
}

export async function waitRoom(p, id) {
    await p.waitForFunction(
        (room) => {
            const data = globalThis.document.documentElement.dataset;
            const view = JSON.parse(data.renderStats ?? '{}');
            return data.scene === 'village' && view.room === room && view.tick > 0;
        },
        id,
        { timeout: 12000 },
    );
}

export async function waitStandby(p) {
    await p
        .locator('#game[hidden][data-bridge=standby] iframe')
        .waitFor({ state: 'attached', timeout: 15000 });
    assert.equal(await p.locator('#game iframe').count(), 1);
    assert.equal(await p.locator('#game iframe').isVisible(), false);
    // The closed panel keeps its opened layout size so the showcase document
    // prepared behind it never boots in a 0x0 viewport.
    const closed = await p.locator('#game iframe').evaluate((frame) => ({
        width: frame.clientWidth,
        height: frame.clientHeight,
        innerWidth: frame.contentWindow.innerWidth,
        innerHeight: frame.contentWindow.innerHeight,
        surface: frame.parentElement.dataset.surface,
        inert: frame.parentElement.inert && frame.inert,
    }));
    assert.ok(closed.width > 0 && closed.height > 0, JSON.stringify(closed));
    assert.equal(closed.innerWidth, closed.width);
    assert.equal(closed.innerHeight, closed.height);
    assert.equal(closed.surface, 'panel');
    assert.equal(closed.inert, true);
}

// Serve only the client document. Each activation creates its own UI and
// cleanup through the real SDK. Tokens distinguish a reload from a DOM swap.
export function fixtureHTML(sdk, actions) {
    return `<!doctype html><title>Standby fixture</title><script src="/bloom-community/vendor/browser-loader.js"></script><link rel="modulepreload" data-community-entry href="${sdk}"><body><script type="module">
        import {joinCommunity} from ${JSON.stringify(sdk)};
        const state=document.body.dataset;
        state.document=crypto.randomUUID();
        state.activations='0';
        joinCommunity({
            actions:${JSON.stringify(actions)},
            prepare:()=>{state.prepared='true'},
            activate:async connection=>{
                state.activations=String(Number(state.activations)+1);
                const button=document.createElement('button');
                button.id='fixture-return';
                button.dataset.action=connection.action;
                button.dataset.surface=connection.surface;
                button.dataset.launch=connection.launchId;
                button.textContent=connection.action+'/'+connection.surface;
                button.onclick=connection.requestReturn;
                document.body.append(button);
                connection.onDeactivate(()=>button.remove());
                if(connection.surface==='panel')connection.onClose(connection.requestReturn);
                connection.ready();
            }
        });
    </script>`;
}

export async function fixtureState(p) {
    const frame = p.locator('#game iframe');
    return frame.evaluate((el) => {
        const { document: token, activations, prepared } = el.contentDocument.body.dataset;
        return {
            token,
            activations: Number(activations),
            prepared: prepared === 'true',
            buttons: el.contentDocument.querySelectorAll('button').length,
        };
    });
}

export async function enterHall(p, { standby = true } = {}) {
    await approachDoor(p);
    // Holding W against the wall must still allow entry.
    await waitRoom(p, 'soulmori');
    await p.keyboard.up('w');
    if (standby) await waitStandby(p);
}

export async function choosePad(p, id) {
    const { pads } = await stats(p);
    const pad = pads.find((item) => item.id === id);
    assert.ok(pad, 'Missing hall pad: ' + id);
    await p.mouse.click(pad.screen.x, pad.screen.y);
}

export async function enterGame(p, id = 'solo') {
    await enterHall(p);
    await choosePad(p, id);
    await p.locator('#game[data-surface=game] iframe').waitFor({ timeout: 10000 });
}

export async function verifyHallReturn(p, { standby = true } = {}) {
    await p.locator('#game').waitFor({ state: 'hidden' });
    if (standby) await waitStandby(p);
    await waitRoom(p, 'soulmori');
    const { tick } = await stats(p);
    await p.waitForFunction(
        (t) => {
            const view = JSON.parse(
                globalThis.document.documentElement.dataset.renderStats ?? '{}',
            );
            return view.room === 'soulmori' && view.tick >= t + 25;
        },
        tick,
        { timeout: 5000 },
    );
    assert.equal(await p.locator('#game').isVisible(), false);
    if (standby) await waitStandby(p);
    assert.equal(await p.locator('#entryProgress').isVisible(), false);
}

export async function leaveHall(p, viaPad = false) {
    if (viaPad) await choosePad(p, 'exit');
    else await p.locator('#leaveRoom').click();
    await waitRoom(p, null);
}
