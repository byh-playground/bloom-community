import { selectRoomProfile } from '../vendor/game-server.js';
import { CHANNEL_CAPACITY } from '../src/channel.js';

const timeoutMs = 15000;
const slug = (value) => typeof value === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(value);

function normalize(rooms, count) {
    if (
        !Array.isArray(rooms) ||
        rooms.length > CHANNEL_CAPACITY ||
        !selectRoomProfile(rooms, count)
    )
        return null;
    return rooms
        .map(({ minPlayers, maxPlayers, actions, startAction }) => ({
            minPlayers,
            maxPlayers,
            actions: [...actions].sort(),
            startAction,
        }))
        .sort((a, b) => a.minPlayers - b.minPlayers);
}

// Only commit when every connected endpoint has loaded the same game contract.
export function createHallEntry(send, admit) {
    const pending = new Map();
    function finish(trip, success) {
        globalThis.clearTimeout(trip.timer);
        for (const seat of trip.seats) pending.delete(seat);
        if (success) return admit(trip);
        for (const seat of trip.seats)
            if (seat.socket) send(seat.socket, { type: 'hall-cancel', key: trip.key });
    }
    function start(member, seats, game) {
        if (pending.has(member)) return;
        if (
            !slug(game) ||
            seats.length < 2 ||
            seats.some((s) => s.away || s.socket?.readyState !== 1 || pending.has(s))
        ) {
            send(member.socket, { type: 'hall-cancel', key: null });
            return;
        }
        const key = globalThis.crypto.randomUUID();
        const trip = { game, key, seats, accepted: new Set() };
        trip.timer = globalThis.setTimeout(() => finish(trip, false), timeoutMs);
        trip.timer.unref?.();
        for (const seat of seats) {
            pending.set(seat, trip);
            send(seat.socket, { type: 'hall-prepare', game, key, size: seats.length });
        }
    }
    return {
        start,
        has: (member) => pending.has(member),
        respond(member, message) {
            const trip = pending.get(member);
            if (!trip || message.key !== trip.key) return;
            if (message.type === 'hall-cancel') return finish(trip, false);
            if (trip.accepted.has(member)) return;
            const profiles = normalize(message.rooms, trip.seats.length);
            if (
                !profiles ||
                (trip.profiles && JSON.stringify(profiles) !== JSON.stringify(trip.profiles))
            )
                return finish(trip, false);
            trip.profiles = profiles;
            trip.accepted.add(member);
            if (trip.accepted.size === trip.seats.length)
                finish(
                    trip,
                    trip.seats.every((s) => s.socket?.readyState === 1 && !s.away),
                );
        },
        abort(member) {
            const trip = pending.get(member);
            if (trip) finish(trip, false);
        },
    };
}
