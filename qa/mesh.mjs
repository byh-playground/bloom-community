import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';
import { CHANNEL_PROTOCOL } from '../src/channel.js';
import { leaveHall, waitRoom, waitStandby } from './entry.mjs';
import { launch, listen, mockClient, readStats, source } from './site.mjs';

// Admission is tested with real control sockets separately from the three WebRTC peers.
async function capacity() {
    const server = source();
    const url = new URL('/multiplayer', await listen(server));
    url.protocol = 'ws:';
    const clients = new Set();
    async function join(ticket) {
        const socket = new WebSocket(url, { handshakeTimeout: 5000 });
        clients.add(socket);
        const signal = AbortSignal.timeout(5000);
        const result = new Promise((resolve, reject) => {
            let issued;
            socket.on('error', reject);
            signal.addEventListener('abort', () => reject(signal.reason), { once: true });
            socket.on('message', (data) => {
                const msg = JSON.parse(data);
                if (msg.type === 'error') reject(Error(msg.code));
                if (msg.type === 'welcome') issued = msg.ticket;
                if (msg.type === 'roster') resolve({ ...msg, ticket: issued, socket });
            });
            socket.once('open', () =>
                socket.send(
                    JSON.stringify({
                        type: 'join',
                        protocol: CHANNEL_PROTOCOL,
                        avatar: 0,
                        away: false,
                        ticket,
                    }),
                ),
            );
        });
        return result;
    }
    try {
        const seats = [];
        for (let index = 0; index < 20; index++) {
            const seat = await join();
            assert.ok(seat.ticket);
            assert.equal(seat.seats.length, index + 1);
            if (index) assert.equal(seat.roomId, seats[0].roomId);
            seats.push(seat);
        }
        assert.equal(new Set(seats.map((s) => s.you)).size, 20);
        const first = seats[0];
        const overflow = await join();
        assert.notEqual(overflow.roomId, first.roomId);
        assert.equal(overflow.seats.length, 1);
        const guest = seats[1];
        guest.socket.close();
        await once(guest.socket, 'close');
        const resumed = await join(guest.ticket);
        assert.equal(resumed.roomId, first.roomId);
        assert.equal(resumed.you, guest.you);
        assert.equal(resumed.seats.length, 20);
        resumed.socket.send(JSON.stringify({ type: 'leave' }));
        await once(resumed.socket, 'close');
        const replacement = await join();
        assert.equal(replacement.roomId, first.roomId);
        assert.equal(replacement.seats.length, 20);
        console.log('20 seats, separate 21st join, ticket resume and vacated seat reuse passed');
    } finally {
        for (const socket of clients) socket.terminate();
        server.close();
    }
}

async function wait(page, label, check) {
    const until = Date.now() + 12000;
    let view;
    do {
        view = await readStats(page);
        if (view.mesh && (await check(view.mesh, view))) return view;
        await delay(45);
    } while (Date.now() < until);
    throw Error(
        label +
            ' ' +
            JSON.stringify({ mesh: view.mesh, player: view.player, residents: view.residents }),
    );
}

async function play() {
    const server = source();
    const address = await listen(server);
    const browser = await launch();
    const errors = [];
    async function join() {
        const page = await browser.newPage({
            viewport: { width: 960, height: 540 },
            serviceWorkers: 'block',
        });
        page.setDefaultTimeout(12000);
        page.on('pageerror', (error) => errors.push(error.message));
        await page.route('**/*', (route) =>
            new URL(route.request().url()).origin === new URL(address).origin
                ? route.continue()
                : route.abort(),
        );
        await mockClient(page, address);
        await page.goto(address);
        const { mesh } = await wait(page, 'joining', (m) => m.you && m.confirmedTick > 0);
        return { page, id: mesh.you };
    }
    try {
        const host = await join();
        const a = await join();
        const b = await join();
        const initial = await wait(host.page, 'owner links', (m) => m.openCount === 2);
        assert.equal(initial.mesh.host, host.id);
        const remote = (s) => s.residents.find((r) => r.id === a.id);
        const before = await wait(
            b.page,
            'late join',
            (m, s) => m.openCount === 1 && remote(s)?.pose,
        );
        assert.equal(before.mesh.roomId, initial.mesh.roomId);
        const origin = remote(before).pose;
        // Move clear of the owner at the centre so a click can select this guest even
        // when the camera projects two different depths onto the same billboard.
        await a.page.mouse.move(730, 390);
        await a.page.keyboard.down('d');
        await wait(b.page, 'guest-to-guest movement and cursor', (m, s) => {
            const pose = remote(s)?.pose;
            return (
                m.directPeers.includes(a.id) &&
                pose?.x > Math.max(520, origin.x + 5) &&
                Math.hypot(pose.cx - origin.cx, pose.cy - origin.cy) > 5
            );
        });
        await a.page.keyboard.up('d');
        const stopped = await wait(
            a.page,
            'stop',
            (_, s) => s.player.dx === 0 && s.player.x > origin.x + 5,
        );
        const synced = await wait(b.page, 'remote convergence', async (m, s) => {
            if (m.confirmedTick <= stopped.mesh.confirmedTick + 5) return false;
            const current = await readStats(a.page);
            const pose = remote(s)?.pose;
            return (
                pose?.dx === 0 &&
                current.player.dx === 0 &&
                Math.hypot(pose.x - current.player.x, pose.y - current.player.y) < 1
            );
        });
        console.log(
            'Three browsers, direct guest input, cursor and movement converged',
            remote(synced).pose,
        );
        const target = remote(synced);
        await b.page.mouse.click(target.x, target.y);
        await wait(a.page, 'invitation', (m) => m.invitedBy === b.id && m.chain.length === 1);
        await a.page.locator('#decline').click();
        await wait(a.page, 'decline', (m) => m.chain.length === 1 && !m.invitedBy);
        const again = remote(await readStats(b.page));
        await b.page.mouse.click(again.x, again.y);
        await wait(
            a.page,
            'second invitation',
            (m) => m.invitedBy === b.id && m.chain.length === 1,
        );
        await a.page.locator('#action').click();
        await wait(a.page, 'accept', (m) => m.chain.length === 2 && m.chain.includes(b.id));
        await wait(b.page, 'party', (m) => m.chain.length === 2 && m.chain.includes(a.id));
        await host.page.close();
        const successor = await wait(
            a.page,
            'host handover',
            (m) => m.host === a.id && m.epoch > initial.mesh.epoch && m.openCount === 1,
        );
        assert.equal(successor.mesh.roomId, initial.mesh.roomId);
        await wait(
            b.page,
            'confirmed after handover',
            (m) =>
                m.host === a.id &&
                m.chain.length === 2 &&
                m.chain.includes(a.id) &&
                m.confirmedTick > successor.mesh.confirmedTick + 3,
        );
        await b.page.reload();
        const resumed = await wait(
            b.page,
            'party resume',
            (m) =>
                m.you === b.id &&
                m.host === a.id &&
                m.chain.length === 2 &&
                m.chain.includes(a.id) &&
                m.openCount === 1 &&
                m.confirmedTick > 0,
        );
        assert.equal(resumed.mesh.roomId, initial.mesh.roomId);
        const { portal } = await readStats(a.page);
        await a.page.mouse.click(portal.x, portal.y);
        const halls = await Promise.all(
            [a, b].map(async ({ page, id }) => {
                await waitRoom(page, 'soulmori');
                await waitStandby(page);
                const view = await readStats(page);
                assert.equal(view.hall.you, id);
                assert.deepEqual([...view.hall.members].sort(), [a.id, b.id].sort());
                assert.deepEqual(view.hall.ready, []);
                assert.equal(view.handLinks, 0);
                assert.deepEqual(view.pads.map((p) => p.id).sort(), [
                    'equipment',
                    'exit',
                    'ready',
                    'showcase',
                ]);
                return view.hall.roomId;
            }),
        );
        assert.ok(halls[0]);
        assert.equal(halls[0], halls[1]);
        await leaveHall(a.page);
        await wait(
            a.page,
            'released hand after exiting',
            (m) => m.chain.length === 1 && m.chain[0] === a.id && m.seats.length === 1,
        );
        await b.page.waitForFunction(() => {
            const view = JSON.parse(
                globalThis.document.documentElement.dataset.renderStats ?? '{}',
            );
            return view.room === 'soulmori' && view.pads.some((p) => p.id === 'solo');
        });
        const solo = await readStats(b.page);
        assert.deepEqual(solo.pads.map((p) => p.id).sort(), [
            'equipment',
            'exit',
            'multi',
            'showcase',
            'solo',
        ]);
        await leaveHall(b.page);
        const back = await wait(
            a.page,
            'plaza reunion',
            (m, s) =>
                m.host === a.id &&
                m.chain.length === 1 &&
                m.openCount === 1 &&
                s.residents.some((r) => r.id === b.id),
        );
        assert.equal(back.mesh.roomId, initial.mesh.roomId);
        await wait(
            b.page,
            'separate after hall',
            (m, s) =>
                m.chain.length === 1 &&
                m.chain[0] === b.id &&
                !!remote(s) &&
                m.confirmedTick > back.mesh.confirmedTick + 2,
        );
        assert.deepEqual(errors, []);
        console.log(
            'Mutual party consent, host departure, continued confirmation, chain resume, hall entry, solo pads and independent exit passed',
        );
    } finally {
        await browser.close();
        server.close();
    }
}

await capacity();
await play();
