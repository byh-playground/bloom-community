import { fragment, vertex } from './mascot-shader.js';
import { handSocket } from './avatar-art.js';

const corners = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
const slots = ['anchor', 'shape', 'trait', 'tint', 'hands', 'gear'];
const floats = slots.length * 4;

// GameKit owns the program, buffer handles, context restoration and draw statistics.
export function createMascotPass(device, capacity) {
    const stream = new Float32Array(capacity * floats);
    const pipeline = device.createPipeline({
        vertex,
        fragment,
        stride: 8,
        instanceStride: floats * 4,
        attributes: [
            { name: 'a_corner', size: 2, offset: 0 },
            ...slots.map((s, i) => ({
                name: 'i_' + s,
                size: 4,
                offset: i * 16,
                source: 'instance',
            })),
        ],
        uniforms: { u_camera: '4f', u_view: '4f' },
    });
    const buffer = device.createVertexBuffer({ capacityBytes: corners.byteLength });
    const indexBuffer = device.createIndexBuffer({ capacityBytes: indices.byteLength });
    const instanceBuffer = device.createVertexBuffer({ capacityBytes: stream.byteLength });
    let restoreGeneration = -1;
    return {
        draw(entries, matrix, width, height) {
            if (!entries.length) return;
            if (restoreGeneration !== device.stats.restores) {
                device.uploadVertices(buffer, corners);
                device.uploadIndices(indexBuffer, indices);
                restoreGeneration = device.stats.restores;
            }
            let n = 0;
            for (const { pose, shape, swing, gear } of entries) {
                const l = handSocket(swing, -1),
                    r = handSocket(swing, 1);
                stream[n++] = pose.x;
                stream[n++] = pose.y;
                stream[n++] = swing.side;
                stream[n++] = swing.back;
                stream[n++] = shape.rx;
                stream[n++] = shape.ry;
                stream[n++] = shape.bend;
                stream[n++] = shape.taper;
                stream[n++] = shape.notch;
                stream[n++] = shape.crown;
                stream[n++] = shape.family;
                stream[n++] = swing.bob;
                stream[n++] = shape.hue[0];
                stream[n++] = shape.hue[1];
                stream[n++] = shape.hue[2];
                stream[n++] = swing.phase;
                stream[n++] = l.x;
                stream[n++] = l.y;
                stream[n++] = r.x;
                stream[n++] = r.y;
                stream[n++] = swing.headX;
                stream[n++] = swing.headY;
                stream[n++] = gear.hat;
                stream[n++] = gear.scarf;
            }
            device.uploadVertices(instanceBuffer, stream.subarray(0, n));
            device.draw({
                pipeline,
                buffer,
                indexBuffer,
                instanceBuffer,
                instances: entries.length,
                count: indices.length,
                uniforms: {
                    u_camera: [matrix.a, matrix.b, matrix.c, matrix.d],
                    u_view: [matrix.e, matrix.f, width, height],
                },
            });
        },
        dispose() {
            device.deleteVertexBuffer(instanceBuffer);
            device.deleteIndexBuffer(indexBuffer);
            device.deleteVertexBuffer(buffer);
            device.deletePipeline(pipeline);
        },
    };
}
