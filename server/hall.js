import { createReadyRoom, selectRoomProfile } from '../vendor/game-server.js';
import { createRoomMesh } from './mesh.js';

const launchTimeoutMs = 55_000;

const peerId = /^[0-9a-f]{64}$/u;
const signalTypes = new Set(['presence', 'discover', 'offer', 'answer', 'ice']);

// Keep the game connection scoped to the two seats at launch, not whichever
// seats happen to remain later. GameKit owns negotiation and gameplay.
function createDuelRelay(roomId, key, participants, send) {
    const ids = new Map();
    return (member, frame) => {
        if (frame.key !== key || !frame.packet) return;
        const other = participants.find((seat) => seat !== member);
        if (!participants.includes(member) || other.socket?.readyState !== 1) return;
        const { from, to, message } = frame.packet;
        if (
            typeof from !== 'string' ||
            !peerId.test(from) ||
            typeof to !== 'string' ||
            (to !== '*' && !peerId.test(to)) ||
            !signalTypes.has(message?.type) ||
            from === to ||
            (ids.has(member) && ids.get(member) !== from) ||
            ids.get(other) === from ||
            (to !== '*' && ids.get(other) !== to)
        )
            return;
        ids.set(member, from);
        send(other.socket, { type: 'game-signal', roomId, key, packet: { from, to, message } });
    };
}

// A hall is independent from both its original handhold and the game session.
export function createHall({ game, profiles, seats }, send, publicSeat, nextConnection) {
    const room = createRoomMesh(send);
    const { roomId } = room;
    const members = new Set(seats);
    const controls = createReadyRoom({ members: seats.map((s) => s.controlSeat) });
    const panels = new Set();
    const playing = new Set();
    let timer;
    let launch;
    let relay;

    function broadcast() {
        globalThis.clearTimeout(timer);
        const status = controls.snapshot();
        const connected = [...members].filter((s) => s.socket?.readyState === 1);
        const entries = connected
            .filter((s) => !playing.has(s))
            .sort((a, b) => a.index - b.index)
            .map((s) => ({
                socket: s.socket,
                seat: { ...publicSeat(s), away: false, spawn: undefined },
            }));
        const packet = {
            type: 'hall',
            game,
            ...room.update(entries),
            ...status,
            playing: [...playing].map((s) => s.controlSeat),
        };
        for (const member of connected) send(member.socket, { ...packet, you: member.controlSeat });
        if (status.remainingMs !== null) {
            timer = globalThis.setTimeout(start, status.remainingMs);
            timer.unref?.();
        }
    }

    function cancel() {
        if (!launch) return;
        const { key } = launch;
        globalThis.clearTimeout(launch.timer);
        launch = null;
        relay = null;
        playing.clear();
        controls.reset();
        for (const member of members) {
            if (member.socket) send(member.socket, { type: 'travel-cancel', roomId, key });
            member.connection = nextConnection();
        }
        broadcast();
    }

    function start() {
        const profile = selectRoomProfile(profiles, members.size);
        if (
            !profile?.startAction ||
            playing.size ||
            panels.size ||
            [...members].some((s) => s.socket?.readyState !== 1)
        )
            return;
        if (!controls.start()) return broadcast();
        const key = globalThis.crypto.randomUUID();
        launch = {
            key,
            confirmed: new Set(),
            returned: new Set(),
            timer: globalThis.setTimeout(cancel, launchTimeoutMs),
        };
        launch.timer.unref?.();
        if (members.size === 2) relay = createDuelRelay(roomId, key, [...members], send);
        for (const member of members) playing.add(member);
        controls.reset();
        broadcast();
        for (const [slot, member] of [...members].entries())
            send(member.socket, {
                type: 'travel',
                roomId,
                game,
                action: profile.startAction,
                key,
                slot,
                size: members.size,
            });
    }

    function leave(member, notify = true) {
        if (!members.delete(member)) return;
        relay = null;
        controls.leave(member.controlSeat);
        member.hall = null;
        panels.delete(member);
        playing.delete(member);
        if (launch) cancel();
        else broadcast();
        if (notify && member.socket) send(member.socket, { type: 'hall-left', roomId });
    }

    function receive(member, message) {
        if (message.roomId !== roomId || !members.has(member)) return;
        if (message.type === 'mesh-signal') return room.signal(member.socket, message);
        if (message.type === 'hall-leave') return leave(member);
        if (message.type === 'game-signal') return relay?.(member, message);
        if (launch) {
            if (message.type === 'hall-return' && launch.confirmed.has(member)) {
                // A quick return can beat the last ready reply from another tab.
                relay = null;
                launch.returned.add(member);
                return;
            }
            if (message.key !== launch.key) return;
            if (message.type === 'travel-cancel') return cancel();
            if (message.type === 'travel-ready') {
                launch.confirmed.add(member);
                if (launch.confirmed.size === members.size) {
                    globalThis.clearTimeout(launch.timer);
                    const { returned } = launch;
                    launch = null;
                    for (const seat of returned) {
                        playing.delete(seat);
                        seat.connection = nextConnection();
                    }
                    if (returned.size) broadcast();
                }
            }
            return;
        }
        if (message.type === 'hall-return') {
            if (!playing.delete(member)) return;
            relay = null;
            member.connection = nextConnection();
        } else if (playing.has(member)) return;
        else if (message.type === 'hall-panel') {
            panels.add(member);
            controls.unready(member.controlSeat);
        } else if (message.type === 'hall-back') {
            if (!panels.delete(member)) return;
        } else if (message.type === 'hall-toggle') {
            if (
                panels.has(member) ||
                playing.size ||
                !selectRoomProfile(profiles, members.size)?.startAction
            )
                return;
            controls.toggle(member.controlSeat);
        } else return;
        broadcast();
    }

    return {
        broadcast,
        receive,
        leave,
        disconnect(member) {
            controls.unready(member.controlSeat);
            if (launch) cancel();
            else broadcast();
        },
    };
}
