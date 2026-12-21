import { encodeMeshDirect, readMeshDirect } from '../../vendor/transport.js';
import {
    decodeCommand,
    encodeCommand,
    payloadBytes,
    validCommand,
} from '../simulation/commands.js';
import { createEdges } from './edges.js';

const codec = { payloadBytes, validPayload: validCommand };

// Hall RTC carries presentation only. Membership and readiness stay on the control socket.
export function createHallLink({ session, worker }) {
    let room, latest;

    function receive(id, value) {
        if (!room || id === room.you || value?.sequence !== 0) return;
        const { input } = decodeCommand(value.payload, []);
        if (!Number.isFinite(input?.cx) || !Number.isFinite(input.cy)) return;
        const { cx: x, cy: y, dx, dy } = input;
        worker.send({ type: 'hall-pose', id, pose: { x, y, dx, dy } });
    }

    const edges = createEdges({
        sendSignal: session.send,
        onOpen(id) {
            if (latest) edges.send(id, encodeMeshDirect(latest, codec));
        },
        onDirect(binding, value) {
            receive(binding.controlSeat, value);
        },
        onMessage(id, frame) {
            if (frame instanceof Uint8Array) receive(id, readMeshDirect(frame, codec));
        },
        onClose(id) {
            console.warn('Hall pose connection closed', id);
        },
        onError(error, id) {
            console.warn('Hall pose unavailable', id, error);
        },
    });

    return {
        update(packet) {
            if (room?.roomId !== packet.roomId || room.you !== packet.you) latest = null;
            room = packet;
            edges.roster(packet);
        },
        signal: edges.signal,
        local({ x, y, dx, dy }) {
            if (!room?.host) return;
            const payload = encodeCommand({ type: 'input', input: { dx, dy, cx: x, cy: y } });
            if (!payload) return;
            latest = { tick: 0, sequence: 0, payload };
            edges.publish(latest);
            if (room.host !== room.you) edges.send(room.host, encodeMeshDirect(latest, codec));
        },
        close() {
            room = latest = null;
            edges.close();
        },
        get openCount() {
            return edges.openCount;
        },
    };
}
