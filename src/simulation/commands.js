import { residents } from '../config.js';

// Two control bytes followed by four float32 values. Map entries use the shared
// entrance order so a click never needs a variable-length string on the wire.
const input = 1,
    resident = 2,
    portal = 3,
    ground = 4,
    release = 5,
    visibility = 6,
    party = 7;
export const payloadBytes = 2 + 4 * Float32Array.BYTES_PER_ELEMENT;
const viewOf = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

export function validCommand(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length !== payloadBytes || bytes[1] > 1)
        return false;
    const kind = bytes[0];
    if (kind < input || kind > party) return false;
    const view = viewOf(bytes);
    for (let at = 2; at < payloadBytes; at += 4) {
        const value = view.getFloat32(at);
        if (!Number.isFinite(value) || Math.abs(value) > 1e6) return false;
        if (kind === input && at < 10 && Math.abs(value) > 1) return false;
    }
    const index = view.getFloat32(10);
    if (kind === resident) return Number.isInteger(index) && index > 0 && index < residents.length;
    if (kind === portal) return Number.isInteger(index) && index >= 0;
    return true;
}

export function encodeCommand(action, entrances) {
    const bytes = new Uint8Array(payloadBytes);
    const view = viewOf(bytes);
    switch (action.type) {
        case 'input': {
            const { dx, dy, cx, cy } = action.input;
            bytes[0] = input;
            view.setFloat32(2, dx);
            view.setFloat32(6, dy);
            if (Number.isFinite(cx) && Number.isFinite(cy)) {
                bytes[1] = 1;
                view.setFloat32(10, cx);
                view.setFloat32(14, cy);
            }
            break;
        }
        case 'select':
            bytes[1] = Number(action.pointerType === 'touch');
            view.setFloat32(2, action.x);
            view.setFloat32(6, action.y);
            if (action.residentIndex !== undefined) {
                bytes[0] = resident;
                view.setFloat32(10, action.residentIndex);
            } else if (action.portalId !== undefined) {
                bytes[0] = portal;
                view.setFloat32(
                    10,
                    entrances.findIndex((entry) => entry.id === action.portalId),
                );
            } else if (action.target) {
                bytes[0] = ground;
                view.setFloat32(10, action.target.x);
                view.setFloat32(14, action.target.y);
            }
            break;
        case 'release':
            bytes[0] = release;
            break;
        case 'visibility':
            bytes[0] = visibility;
            bytes[1] = Number(action.visible);
            break;
        case 'party':
            bytes[0] = party;
            bytes[1] = Number(action.attached);
            break;
    }
    return validCommand(bytes) ? bytes : null;
}

export function decodeCommand(bytes, entrances) {
    if (!validCommand(bytes)) throw new TypeError('Invalid village input');
    const view = viewOf(bytes);
    const x = view.getFloat32(2),
        y = view.getFloat32(6);
    const a = view.getFloat32(10),
        b = view.getFloat32(14);
    const flag = Boolean(bytes[1]);
    switch (bytes[0]) {
        case input:
            return {
                type: 'input',
                input: flag ? { dx: x, dy: y, cx: a, cy: b } : { dx: x, dy: y },
            };
        case release:
            return { type: 'release' };
        case party:
            return { type: 'party', attached: flag };
        case visibility:
            return { type: 'visibility', visible: flag };
        default: {
            const action = { type: 'select', x, y, pointerType: flag ? 'touch' : 'mouse' };
            if (bytes[0] === resident) action.residentIndex = a;
            if (bytes[0] === portal) action.portalId = entrances[a]?.id;
            if (bytes[0] === ground) action.target = { x: a, y: b };
            return action;
        }
    }
}
