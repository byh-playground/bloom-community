const timeoutMs = 55_000;
const slug = (id) => typeof id === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(id);

// The two authenticated seat objects identify the party across plaza/hall transitions.
// No public roster contains the short-lived key or either participant's slot.
export function createPartyTravel(send) {
    const pending = new Map();

    function finish(trip, cancelled) {
        globalThis.clearTimeout(trip.timer);
        for (const seat of trip.seats) pending.delete(seat);
        if (cancelled) {
            for (const seat of trip.seats) {
                if (seat.socket) send(seat.socket, { type: 'travel-cancel', key: trip.key });
            }
        }
    }

    function start(member, partner, { game, action }) {
        const active = pending.get(member);
        if (active && active.game === game && active.action === action) return;
        if (
            active ||
            !member.away ||
            partner?.socket?.readyState !== 1 ||
            partner === member ||
            partner.partner !== member.controlSeat ||
            member.partner !== partner.controlSeat ||
            !slug(game) ||
            !slug(action)
        ) {
            send(member.socket, { type: 'travel-failed' });
            return;
        }
        const key = globalThis.crypto.randomUUID();
        const trip = { game, action, key, seats: [member, partner], ready: new Set() };
        trip.timer = globalThis.setTimeout(() => finish(trip, true), timeoutMs);
        trip.timer.unref?.();
        for (const [slot, seat] of trip.seats.entries()) {
            pending.set(seat, trip);
            send(seat.socket, { type: 'travel', game, action, key, slot });
        }
    }

    return {
        start,
        respond(member, { type, key }) {
            const trip = pending.get(member);
            if (!trip || trip.key !== key) return;
            if (type === 'travel-cancel') finish(trip, true);
            else if (type === 'travel-ready') {
                trip.ready.add(member);
                if (trip.ready.size === trip.seats.length) finish(trip, false);
            }
        },
        abort(member) {
            const trip = pending.get(member);
            if (trip) finish(trip, true);
        },
    };
}
