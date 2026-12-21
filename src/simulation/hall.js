import { village } from '../config.js';

const heartbeatMs = 1000;

// Centred, alternating columns keep small groups together. Three compact rows
// fit between the ready and exit pads of the 20-person shrine.
export function hallSpawn([x, y], bounds, groupIndex) {
    if (!Number.isInteger(groupIndex)) return { x, y };
    const columns = 7;
    const column = groupIndex % columns;
    const step = Math.ceil(column / 2) * (column % 2 ? -1 : 1);
    const dx = Math.min(village.followGapPx * 1.5, Math.min(x - bounds.left, bounds.right - x) / 3);
    const dy = Math.min(village.followGapPx, (bounds.bottom - y) / 2);
    return { x: x + step * dx, y: y + Math.floor(groupIndex / columns) * dy };
}

export function createHallPresence(init, clock, emit) {
    let peers = new Map();
    let revision = 0,
        last,
        lastAt;
    function roster(packet) {
        revision = packet.revision;
        const next = new Map();
        for (const peer of packet.peers) {
            const { controlSeat, connection } = peer;
            const previous = peers.get(controlSeat);
            if (previous && previous.connection === connection) next.set(controlSeat, previous);
            else {
                const { x, y } = hallSpawn(init.spawn, init.bounds, peer.groupIndex ?? peer.index);
                next.set(controlSeat, {
                    connection,
                    pose: { x, y, cx: x, cy: y, dx: 0, dy: 0, fx: 0, fy: -1 },
                });
            }
        }
        peers = next;
        last = null;
    }
    function receive({ id, pose }) {
        const peer = peers.get(id);
        if (!peer || !pose) return;
        const { x, y, dx, dy } = pose;
        const { left, right, top, bottom } = init.bounds;
        if (
            ![x, y, dx, dy].every(Number.isFinite) ||
            x < left ||
            x > right ||
            y < top ||
            y > bottom ||
            Math.abs(dx) > 1 ||
            Math.abs(dy) > 1
        )
            return;
        Object.assign(peer.pose, { x, y, dx, dy, cx: x, cy: y });
        if (dx || dy) Object.assign(peer.pose, { fx: dx, fy: dy });
    }
    function append(tick, poses) {
        if (peers.size) {
            const { x, y, dx, dy } = poses[0];
            const at = clock.tickToMs(tick);
            if (
                !last ||
                x !== last.x ||
                y !== last.y ||
                dx !== last.dx ||
                dy !== last.dy ||
                at - lastAt >= heartbeatMs
            ) {
                last = { x, y, dx, dy };
                lastAt = at;
                emit({ type: 'hall-local', pose: last });
            }
            for (const peer of peers.values()) poses.push(peer.pose);
        }
        return revision;
    }
    return { roster, receive, append };
}
