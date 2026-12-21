import {
    createMeshHostCommandPort,
    MeshCommandReceiver,
    MESH_CANONICAL_TAG,
} from '../../vendor/multiplayer.js';
import { encodeMeshDirect, readMeshDirect } from '../../vendor/transport.js';
import {
    validCommand,
    payloadBytes,
    encodeCommand,
    decodeCommand,
} from '../simulation/commands.js';
import { createEdges } from './edges.js';

const codec = { payloadBytes, validPayload: validCommand };
const prefix = 'plaza';

// The socket authenticates seat bindings. Only the owner can start a replica or close a tick.
export function createPlazaLink({ session, worker, onError }) {
    let roster,
        port,
        receiver,
        repair,
        confirmedTick = 0,
        closed = false;
    const peers = new Map();
    let deadline;
    function awaitOwner(delay) {
        clearTimeout(deadline);
        deadline = setTimeout(() => fail(Error('Village authority did not respond')), delay);
    }
    const send = (id, packet) =>
        edges.send(id, packet instanceof Uint8Array ? packet : JSON.stringify(packet));
    function fail(error) {
        if (!closed) onError(error);
    }
    function reset() {
        clearTimeout(deadline);
        port?.reset();
        port = null;
        receiver?.close();
        receiver = null;
        if (repair) repair.cancel();
        peers.clear();
        edges.close();
        roster = null;
    }
    function startReplica(initial) {
        const { epoch, you, host } = roster;
        const { checkpoint, seats } = initial;
        if (receiver || !Number.isSafeInteger(checkpoint?.tick))
            throw Error('Invalid village admission');
        clearTimeout(deadline);
        worker.send({ type: 'join', epoch, you, host: false, checkpoint, seats });
        receiver = new MeshCommandReceiver({
            epoch,
            startTick: checkpoint.tick,
            payloadBytes,
            validCommand,
            readBinding: (binding) => binding,
            deliverProvisional: (row) => worker.send({ type: 'direct', row }),
            deliverCanonical: (bytes) => worker.send({ type: 'canonical', bytes }),
            requestExact: (tick) =>
                new Promise((resolve, reject) => {
                    const timer = setTimeout(() => repair?.cancel(), 1500);
                    const clear = () => {
                        clearTimeout(timer);
                        repair = null;
                    };
                    repair = {
                        tick,
                        finish: (payloads) => {
                            clear();
                            resolve(payloads.map((p) => Uint8Array.from(p)));
                        },
                        cancel: () => {
                            clear();
                            reject(Error('Village command recovery interrupted'));
                        },
                    };
                    if (!send(host, { type: 'plaza-repair', epoch, tick })) repair.cancel();
                }),
        });
    }
    // Connection-scoped command sequences start above zero. Zero is presentation only.
    function cursor(binding, value) {
        if (value.sequence !== 0) return false;
        if (binding.controlSeat !== roster.you) {
            const action = decodeCommand(value.payload, []);
            if (Number.isFinite(action.input?.cx))
                worker.send({
                    type: 'cursor',
                    id: binding.controlSeat,
                    connection: binding.connection,
                    cx: action.input.cx,
                    cy: action.input.cy,
                });
        }
        return true;
    }
    function publish(value) {
        edges.publish(value);
        if (!port) send(roster.host, encodeMeshDirect(value, codec));
    }
    function receive(id, data) {
        const packet = typeof data === 'string' ? JSON.parse(data) : null;
        if (port) {
            const peer = peers.get(id);
            if (!peer) return;
            if (packet) port.receive(peer, packet, (reply) => send(id, reply));
            else {
                const value = readMeshDirect(data, codec);
                if (value && !cursor(peer, value)) worker.send({ type: 'accept', id, value });
            }
            return;
        }
        if (id !== roster.host) return;
        if (packet) {
            if (packet.type === 'initial' && packet.epoch === roster.epoch) startReplica(packet);
            else if (packet.type === 'sync' && packet.epoch === roster.epoch) worker.send(packet);
            else if (
                packet.type === 'plaza-exact' &&
                packet.epoch === roster.epoch &&
                repair &&
                packet.tick === repair.tick
            )
                repair.finish(packet.payloads);
        } else if (receiver && data[0] === MESH_CANONICAL_TAG) {
            const current = receiver;
            current.seal(data.subarray(1)).catch((error) => {
                if (current === receiver) fail(error);
            });
        }
    }
    const edges = createEdges({
        sendSignal: session.send,
        onOpen(id) {
            if (!port) return;
            const seat = roster.seats.find((s) => s.controlSeat === id);
            if (!seat) return;
            const peer = {
                ...seat,
                socket: {
                    close: () => {
                        port?.detach(peer.socket);
                        peers.delete(id);
                        edges.drop(id);
                    },
                },
            };
            peers.set(id, peer);
            worker.send({ type: 'bootstrap', id, connection: seat.connection });
        },
        onDirect(binding, input) {
            if (!cursor(binding, input)) receiver?.direct(binding, input);
        },
        onMessage(id, data) {
            try {
                receive(id, data);
            } catch (error) {
                if (!port) fail(error);
                else console.warn('Invalid guest message', id, error);
            }
        },
        onClose(id) {
            const peer = peers.get(id);
            if (peer) port?.detach(peer.socket);
            peers.delete(id);
            // A roster change cancels this deadline during a normal host transfer.
            if (id === roster?.host) awaitOwner(3000);
        },
        onError(error, id) {
            if (id === roster?.host) fail(error);
            else console.warn('Village peer disconnected', id, error);
        },
    });
    function update(packet) {
        const { epoch, you, host } = packet;
        const seats = packet.seats.filter((s) => !s.away);
        if (!seats.some((s) => s.controlSeat === you)) return;
        const changed =
            !roster ||
            roster.epoch !== epoch ||
            roster.roomId !== packet.roomId ||
            roster.host !== host;
        if (changed) reset();
        roster = packet;
        if (you === host) {
            if (changed)
                port = createMeshHostCommandPort({
                    payloadBytes,
                    messagePrefix: prefix,
                    sendLocal: () => true,
                    connectionOf: (peer) => peer.connection,
                });
            for (const [id, peer] of peers)
                if (!seats.some((s) => s.controlSeat === id && s.connection === peer.connection)) {
                    port.detach(peer.socket);
                    peers.delete(id);
                }
            worker.send({ type: changed ? 'owner' : 'roster', epoch, you, host: true, seats });
        } else if (changed) {
            worker.send({ type: 'pause' });
            awaitOwner(20000);
        }
        edges.roster(packet);
    }
    function handle(event) {
        if (!roster || roster.epoch !== event.epoch) return;
        switch (event.type) {
            case 'publish':
                publish(event.value);
                break;
            case 'cursor':
                publish({
                    tick: 0,
                    sequence: 0,
                    payload: encodeCommand({
                        type: 'input',
                        input: { dx: 0, dy: 0, cx: event.cx, cy: event.cy },
                    }),
                });
                break;
            case 'initial': {
                const peer = peers.get(event.id);
                if (!peer || peer.connection !== event.connection) return;
                send(event.id, event);
                port.startGuest(
                    peer,
                    { id: roster.roomId, epoch: roster.epoch },
                    event.checkpoint.tick,
                    (data) => send(event.id, data),
                );
                break;
            }
            case 'sync':
                for (const id of peers.keys()) send(id, event);
                break;
            case 'seal': {
                if (!port) return;
                const { group, canonical } = event;
                const broadcast = port.seal({
                    group,
                    canonical,
                    playerIndex: (id) => group.players.indexOf(id),
                });
                for (const [id, peer] of peers) broadcast(peer, (data) => send(id, data));
                break;
            }
            case 'progress':
                confirmedTick = event.tick;
                break;
        }
    }
    return {
        update,
        handle,
        signal: edges.signal,
        disconnect() {
            reset();
            worker.send({ type: 'pause' });
        },
        close() {
            closed = true;
            reset();
        },
        debug() {
            if (!roster) return null;
            const { you, host, epoch, roomId, seats } = roster;
            const me = seats.find((s) => s.controlSeat === you);
            return {
                you,
                host,
                epoch,
                roomId,
                seats: seats.filter((s) => !s.away).map((s) => s.controlSeat),
                partner: me?.partner,
                invitedBy: me?.invitedBy,
                openCount: edges.openCount,
                directPeers: edges.directPeers,
                confirmedTick,
            };
        },
    };
}
