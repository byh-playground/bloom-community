import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { approachDoor, choosePad, leaveHall, verifyReturn, waitRoom } from './entry.mjs';

const address = process.argv[2];
if (!address)
    throw Error('Usage: node qa/extensibility.mjs http://127.0.0.1:PORT/bloom-community/');
const gameId = 'test-game',
    name = '별빛 공방';
const root = new URL('/test-game/', address);
const sdk = new URL('src/integration/bridge.js', address);
const actions = [
    { id: 'weave', name: '직조', surface: 'panel' },
    { id: 'fuse', name: '융합', surface: 'panel' },
    { id: 'trade', name: '교환', surface: 'panel' },
    { id: 'glide', name: '활공', surface: 'game' },
    { id: 'mine', name: '채광', surface: 'game' },
    { id: 'sail', name: '항해', surface: 'game' },
];
const manifest = {
    version: 3,
    sdk: 2,
    id: gameId,
    name,
    building: 'building.json',
    interior: 'interior.json',
    actions: [...actions, { id: 'future', name: '미지원', surface: 'future' }],
};
const building = {
    width: 168,
    depth: 67.2,
    door: [67.2, 67.2, 33.6, 33.6],
    texture: 'wall.png',
    faces: [
        {
            points: [
                [0, 67.2, 92],
                [168, 67.2, 92],
                [168, 67.2, 0],
                [0, 67.2, 0],
            ],
            uv: [0, 0, 32, 32],
        },
    ],
};
const positions = [
    [340, 170],
    [480, 170],
    [620, 170],
    [340, 280],
    [480, 280],
    [620, 280],
    [340, 390],
    [480, 420],
];
const interior = {
    version: 1,
    bounds: { left: 290, right: 680, top: 125, bottom: 465 },
    spawn: [535, 355],
    floor: 'floor.png',
    icons: 'icons.png',
    pads: [...manifest.actions, { id: 'exit' }].map(({ id }, i) => ({
        id,
        x: positions[i][0],
        y: positions[i][1],
        radius: 31,
        icon: [i * 16, 0, 16, 16],
        color: '#e79e52',
    })),
};

async function fixture(url, actions) {
    const { joinCommunity } = await import(url);
    const connection = await joinCommunity({ actions });
    const button = globalThis.document.querySelector('button');
    button.textContent = connection.action + '/' + connection.surface;
    button.onclick = connection.requestReturn;
    connection.onClose(connection.requestReturn);
    connection.ready();
}

const browser = await chromium.launch({
    executablePath: process.env.COMMUNITY_QA_BROWSER || undefined,
    args:
        process.env.COMMUNITY_QA_BROWSER && process.platform === 'win32'
            ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
            : ['--enable-unsafe-swiftshader'],
});
try {
    const p = await browser.newPage({
        viewport: { width: 960, height: 540 },
        serviceWorkers: 'block',
    });
    p.setDefaultTimeout(13000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    const json = { 'hd.json': manifest, 'building.json': building, 'interior.json': interior };
    const art = await p.evaluate(() => {
        function texture(width, height, color) {
            const c = globalThis.document.createElement('canvas');
            c.width = width;
            c.height = height;
            const g = c.getContext('2d');
            g.fillStyle = color;
            g.fillRect(0, 0, width, height);
            g.fillStyle = '#ffcc80';
            for (let x = 4; x < width; x += 16) g.fillRect(x, 4, 8, 8);
            return c.toDataURL().split(',')[1];
        }
        return {
            'wall.png': texture(32, 32, '#774c25'),
            'floor.png': texture(960, 552, '#253747'),
            'icons.png': texture(128, 16, '#49335e'),
        };
    });
    const fetched = new Set();
    let existingBuilding = false;
    p.on('response', (res) => {
        if (
            res.url() === new URL('/bloom-soulmori/community/building.json', address).href &&
            res.ok()
        )
            existingBuilding = true;
    });
    // Only the Tiled registration and the second game's own files are substituted.
    await p.route(new URL('village/plaza.tmj', address).href, async (route) => {
        const response = await route.fetch();
        const map = await response.json();
        const games = map.layers.find((l) => l.name === 'Games').objects;
        const soul = games.find((o) => o.name === 'soulmori');
        const extra = {
            ...soul,
            id: map.nextobjectid++,
            name: gameId,
            properties: [{ name: 'root', type: 'string', value: root.pathname }],
        };
        soul.x -= 144;
        games.unshift(extra);
        await route.fulfill({ response, json: map });
    });
    await p.route(root.href + '**', (route) => {
        const url = new URL(route.request().url());
        if (url.href === root.href + '?bloomCommunity=2')
            return route.fulfill({
                contentType: 'text/html',
                body:
                    '<button></button><script type="module">(' +
                    fixture.toString() +
                    ')(' +
                    JSON.stringify(sdk.href) +
                    ',' +
                    JSON.stringify(actions) +
                    ')</script>',
            });
        const key = url.pathname.slice((root.pathname + 'community/').length);
        fetched.add(key);
        if (Object.hasOwn(json, key)) return route.fulfill({ json: json[key] });
        if (Object.hasOwn(art, key))
            return route.fulfill({
                contentType: 'image/png',
                body: Buffer.from(art[key], 'base64'),
            });
        return route.fulfill({ status: 404 });
    });
    const read = () =>
        p.evaluate(() => JSON.parse(globalThis.document.documentElement.dataset.renderStats));
    await p.goto(address + '?debug=1');
    await waitRoom(p, null);
    assert.ok(existingBuilding);
    await approachDoor(p, name);
    await waitRoom(p, gameId);
    await p.keyboard.up('w');
    const { player, pads } = await read();
    assert.deepEqual([player.x, player.y], interior.spawn);
    assert.deepEqual(pads.map(({ id }) => id).sort(), [...actions.map((a) => a.id), 'exit'].sort());
    for (const key of [...Object.keys(json), ...Object.keys(art)]) assert.ok(fetched.has(key), key);
    // The workshop has its own south boundary and a clear aisle below spawn.
    await p.keyboard.down('s');
    await p.waitForFunction((bottom) => {
        const view = JSON.parse(globalThis.document.documentElement.dataset.renderStats);
        return view.player.y === bottom && view.player.dy > 0;
    }, interior.bounds.bottom);
    await p.keyboard.up('s');
    await p.waitForFunction(
        () => JSON.parse(globalThis.document.documentElement.dataset.renderStats).player.dy === 0,
    );
    assert.equal((await read()).player.y, interior.bounds.bottom);
    // Test both the sixth action and a panel using the actual production bridge.
    for (const { id, surface } of [actions[0], actions[5]]) {
        await choosePad(p, id);
        await p.locator('#game[data-surface=' + surface + '][data-bridge=ready]').waitFor();
        const button = p
            .frameLocator('#game iframe')
            .getByRole('button', { name: id + '/' + surface });
        await button.waitFor();
        if (surface === 'panel') await p.locator('#panelClose').click();
        else await button.click();
        await p.locator('#game iframe').waitFor({ state: 'detached' });
        await waitRoom(p, gameId);
    }
    await leaveHall(p, true);
    await verifyReturn(p);
    assert.deepEqual(errors, []);
    console.log(
        'PASS second game: plaza registry only, custom building/floor/icons/spawn, six valid pads and one unsupported surface, panel/game/exit',
    );
} finally {
    await browser.close();
}
