import { MeshPeerFleet, openMeshRtcPeer, readMeshDirect } from '../../vendor/transport.js';
import { payloadBytes, validCommand } from '../simulation/commands.js';

const codec = { payloadBytes, validPayload: validCommand };

export function createEdges({ sendSignal, onOpen, onClose, onMessage, onDirect, onError }) {
    const options = {
        signalType: 'mesh-signal',
        snapshotBytes: 1024 * 1024,
        rtcConfig: ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
            ? { iceServers: [] }
            : undefined,
    };
    const links = new Map();
    const heard = new Map();
    let local;
    let owner;

    // GameKit owns guest-to-guest connections. The authority uses its reliable links below.
    const fleet = new MeshPeerFleet({
        ...options,
        ...codec,
        send: sendSignal,
        hostSend(frame) {
            for (const id of links.keys()) send(id, frame);
        },
        receiveDirect(binding, input) {
            if (binding.controlSeat !== local?.controlSeat) {
                heard.set(binding.controlSeat, binding.connection);
            }
            onDirect(binding, input);
        },
    });

    function send(id, data) {
        const socket = links.get(id)?.socket;
        if (socket?.readyState !== 1) return false;
        try {
            socket.send(data);
            return true;
        } catch (error) {
            onError(error, id);
            return false;
        }
    }

    function drop(id) {
        const edge = links.get(id);
        if (!edge) return;
        links.delete(id);
        edge.controller.abort();
    }

    async function connect(self, seat) {
        const id = seat.controlSeat;
        const controller = new AbortController();
        const edge = { controller, connection: seat.connection };
        links.set(id, edge);
        let peer;
        try {
            peer = await openMeshRtcPeer({
                ...options,
                id: self.controlSeat,
                remoteId: id,
                initiator: self.index < seat.index,
                epoch: self.epoch,
                signal: controller.signal,
                send: (packet) =>
                    !controller.signal.aborted &&
                    sendSignal({
                        ...packet,
                        roomId: self.roomId,
                        fromConnection: self.connection,
                        toConnection: seat.connection,
                    }),
                subscribe(listener) {
                    edge.signal = listener;
                    return () => {
                        edge.signal = null;
                    };
                },
            });
        } catch (error) {
            if (!controller.signal.aborted) {
                drop(id);
                onError(error, id);
            }
            return;
        }
        if (controller.signal.aborted) {
            peer.close();
            return;
        }
        const { socket } = peer;
        edge.socket = socket;
        const listen = { signal: controller.signal };
        socket.addEventListener(
            'close',
            () => {
                drop(id);
                onClose(id);
            },
            listen,
        );
        socket.addEventListener(
            'message',
            ({ data }) => {
                if (typeof data === 'string') {
                    onMessage(id, data);
                    return;
                }
                const frame = new Uint8Array(data);
                const direct = id === owner.controlSeat && readMeshDirect(frame, codec);
                if (direct) onDirect(owner, direct);
                else onMessage(id, frame);
            },
            listen,
        );
        onOpen(id);
    }

    function close() {
        for (const id of links.keys()) drop(id);
        fleet.close();
        heard.clear();
        local = owner = null;
    }

    function roster(packet) {
        const seats = packet.seats.filter((seat) => !seat.away);
        const active = new Map(seats.map((seat) => [seat.controlSeat, seat]));
        const self = active.get(packet.you);
        if (!self || !active.has(packet.host)) {
            close();
            return;
        }
        if (
            local &&
            (packet.roomId !== local.roomId ||
                packet.epoch !== local.epoch ||
                packet.you !== local.controlSeat ||
                self.connection !== local.connection ||
                packet.host !== owner.controlSeat)
        )
            close();
        ({ local, owner } = fleet.roster({ ...packet, seats }));
        for (const [id, edge] of links) {
            if (edge.connection !== active.get(id)?.connection) drop(id);
        }
        for (const [id, connection] of heard) {
            if (connection !== active.get(id)?.connection) heard.delete(id);
        }
        for (const [id, seat] of active) {
            if (id === packet.you || links.has(id)) continue;
            if (id === packet.host || packet.you === packet.host) void connect(local, seat);
        }
    }

    function signal(packet) {
        if (
            !local ||
            packet.type !== options.signalType ||
            packet.roomId !== local.roomId ||
            packet.epoch !== local.epoch ||
            packet.to !== local.controlSeat ||
            packet.toConnection !== local.connection
        )
            return;
        const edge = links.get(packet.from);
        if (!edge) fleet.signal(packet);
        else if (edge.connection === packet.fromConnection) edge.signal?.(packet);
    }

    return {
        roster,
        signal,
        drop,
        send,
        close,
        publish: (input) => fleet.publish(input),
        get openCount() {
            return [...links.values()].filter((edge) => edge.socket?.readyState === 1).length;
        },
        get directPeers() {
            return [...heard.keys()];
        },
    };
}
