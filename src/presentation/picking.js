import { village, residentScale } from '../config.js';

function subtract(a, b) {
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross([x, y, z], [a, b, c]) {
    return [y * c - z * b, z * a - x * c, x * b - y * a];
}

function dot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

// Two-sided Möller–Trumbore. The unnormalised ray advances one camera-depth
// unit per step, so hits compare directly with the projected billboard depth.
function triangleDepth(origin, ray, a, b, c) {
    const ab = subtract(b, a),
        ac = subtract(c, a);
    const normal = cross(ray, ac);
    const det = dot(ab, normal);
    if (Math.abs(det) < 1e-8) return Infinity;
    const delta = subtract(origin, a);
    const u = dot(delta, normal) / det;
    if (u < 0 || u > 1) return Infinity;
    const side = cross(delta, ab);
    const v = dot(ray, side) / det;
    if (v < 0 || u + v > 1) return Infinity;
    const depth = dot(ac, side) / det;
    return depth > 0 ? depth : Infinity;
}

export function pick(camera, buildings, characters, clientX, clientY) {
    const { eye, right, up, forward, width, height, focal } = camera;
    const u = (clientX - width / 2) / focal;
    const v = (height / 2 - clientY) / focal;
    const origin = [eye.x, eye.y, eye.z];
    const ray = ['x', 'y', 'z'].map((axis) => forward[axis] + u * right[axis] + v * up[axis]);
    let hit = null;
    let nearest = Infinity;
    for (const { faces, portal } of buildings) {
        for (const {
            points: [a, b, c, d],
        } of faces) {
            const depth = Math.min(
                triangleDepth(origin, ray, a, b, c),
                triangleDepth(origin, ray, a, c, d),
            );
            if (depth < nearest) {
                nearest = depth;
                hit = { portalId: portal.id };
            }
        }
    }
    for (const { pose, index, shape } of characters) {
        if (index === 0) continue;
        const centre = camera.project(pose.x, pose.y, village.selectionOffsetYPx);
        if (centre.depth <= 0 || centre.depth >= nearest) continue;
        const x = (clientX - centre.x) / centre.scale;
        const y = (clientY - centre.y) / centre.scale;
        const radius = shape.rx * residentScale;
        if ((x / (radius + 3)) ** 2 + (y / (village.selectionOffsetYPx + 4)) ** 2 <= 1) {
            nearest = centre.depth;
            hit = { residentIndex: index };
        }
    }
    return hit;
}
