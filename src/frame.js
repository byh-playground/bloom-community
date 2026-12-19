import { residents } from './config.js';

const channels = ['x', 'y', 'cx', 'cy', 'dx', 'dy', 'fx', 'fy'];
const wordBytes = Float32Array.BYTES_PER_ELEMENT;
export const FRAME_BYTES = wordBytes * (1 + residents.length * channels.length);

export function writeFrame(bytes, tick, poses) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    view.setUint32(0, tick, true);
    let offset = wordBytes;
    for (const pose of poses) {
        for (const key of channels) {
            view.setFloat32(offset, pose[key], true);
            offset += wordBytes;
        }
    }
}

export function readFrame(bytes, poses) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = wordBytes;
    for (const pose of poses) {
        for (const key of channels) {
            pose[key] = view.getFloat32(offset, true);
            offset += wordBytes;
        }
    }
    return view.getUint32(0, true);
}
