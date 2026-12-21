import { createMeshIdentity } from '../vendor/game-server.js';

// A plaza and each private hall have distinct signal routes and owner generations.
// Replace the live socket map before binding: a departed slot can never signal.
export function createRoomMesh(send) {
    const roomId = globalThis.crypto.randomUUID();
    let host = null;
    let epoch = 0;
    const active = new Map();
    const identity = createMeshIdentity({
        roomId,
        authority: () => host && { socket: host.socket, roomId, epoch },
        authSeat: (socket) =>
            socket && [...active.values()].find((s) => s.socket === socket)?.controlSeat,
        socketForSeat: (id) => active.get(id)?.socket,
        send,
    });

    function update(entries) {
        const previous = host;
        const live = entries.filter(({ seat }) => !seat.away);
        const changed = live.filter(
            ({ seat }) => active.get(seat.controlSeat)?.connection !== seat.connection,
        );
        active.clear();
        for (const { seat, socket } of live)
            active.set(seat.controlSeat, {
                controlSeat: seat.controlSeat,
                socket,
                connection: seat.connection,
            });
        const retained = previous && active.get(previous.id)?.connection === previous.connection;
        if (!retained) {
            const id = live[0]?.seat.controlSeat;
            host = id ? { id, ...active.get(id) } : null;
            if (host) epoch++;
        }
        for (const { seat } of retained ? changed : live) {
            if (!identity.bind(host.socket, { roomId, epoch, binding: seat }))
                throw Error('Invalid room seat');
        }
        return { roomId, epoch, host: host?.id ?? null, seats: entries.map(({ seat }) => seat) };
    }

    return { roomId, update, signal: (socket, packet) => identity.signal(socket, packet) };
}
