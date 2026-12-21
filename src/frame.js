import { CHANNEL_CAPACITY } from './channel.js';
import { residents } from './config.js';

const channels = ['x', 'y', 'cx', 'cy', 'dx', 'dy', 'fx', 'fy'];
const wordBytes = Float32Array.BYTES_PER_ELEMENT;
// A mailbox is fixed-size even as remote seats join and leave.
const headerBytes = 3 * wordBytes;
const capacity = CHANNEL_CAPACITY + residents.length - 1;
export const FRAME_BYTES = headerBytes + wordBytes * capacity * channels.length;

export function writeFrame(bytes, sequence, poses, revision = 0) {
    if (poses.length > capacity) throw new RangeError('Village frame exceeds seat capacity');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    view.setUint32(0, sequence, true);
    view.setUint32(wordBytes, revision, true);
    view.setUint32(2 * wordBytes, poses.length, true);
    let offset = headerBytes;
    for (const pose of poses) {
        for (const key of channels) {
            view.setFloat32(offset, pose[key], true);
            offset += wordBytes;
        }
    }
}

export function readFrame(bytes, poses, revision = 0) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // The roster event and presentation bytes travel on separate lanes.
    if (
        view.getUint32(wordBytes, true) !== revision ||
        view.getUint32(2 * wordBytes, true) !== poses.length
    )
        return -1;
    let offset = headerBytes;
    for (const pose of poses) {
        for (const key of channels) {
            pose[key] = view.getFloat32(offset, true);
            offset += wordBytes;
        }
    }
    return view.getUint32(0, true);
}
