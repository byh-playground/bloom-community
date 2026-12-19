import { VectorContext, WebGLDevice } from '../../vendor/rendering.js';
import { directions, portals, residents } from '../config.js';
import { bakeVillage, cursorSize, portalSize, spriteSize } from './art.js';

function connector(c, x, y, toX, toY, color, dashed = false) {
    c.strokeStyle = color;
    c.lineWidth = dashed ? 1 : 3;
    c.setLineDash(dashed ? [3, 5] : []);
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(toX, toY);
    c.stroke();
}
function sprite(c, region, x, y, size) {
    c.drawRegion(region, Math.round(x - size.originX), Math.round(y - size.originY));
}

export function createRenderer(canvas) {
    const device = new WebGLDevice(canvas);
    let c, art;
    try {
        c = new VectorContext(device);
        art = bakeVillage(device.textureAtlas);
    } catch (error) {
        c?.dispose();
        device.dispose();
        throw error;
    }
    const byId = new Map(residents.map(({ id }, i) => [id, i]));
    const characters = [];
    let disposed = false;
    let lastParty = null;
    let joinedAtMs = -Infinity;
    const calm = globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function draw(frame, party, camera) {
        if (disposed) return null;
        const elapsedMs = frame.timeMs;
        if (!c.beginFrame({ clearColor: [0.08, 0.14, 0.17, 1] })) return null;
        camera.applyToContext(c);
        c.drawRegion(art.backdrop, 0, 0);
        portals.forEach((p, i) => sprite(c, art.gates[i], p.x, p.y, portalSize));
        const gate = portals.find((p) => p.previewUrl);
        if (gate) {
            c.globalAlpha = calm ? 0.24 : 0.23 + (Math.sin(elapsedMs / 390) + 1) * 0.13;
            sprite(c, art.pulse, gate.x, gate.y, portalSize);
            c.globalAlpha = 1;
        }

        if (party !== lastParty) {
            if (party !== null) joinedAtMs = elapsedMs;
            lastParty = party;
        }
        if (party !== null) {
            const local = frame.sample(residents[0].id, 0),
                mate = frame.sample(residents[party].id, 0);
            if (local && mate) {
                const length = Math.max(1, Math.hypot(local.x - mate.x, local.y - mate.y));
                const armX = ((mate.x - local.x) / length) * 12,
                    armY = ((mate.y - local.y) / length) * 8;
                connector(
                    c,
                    local.x + armX,
                    local.y - 16 + armY,
                    mate.x - armX,
                    mate.y - 16 - armY,
                    '#efcc91',
                    length > 56,
                );
                const age = elapsedMs - joinedAtMs;
                if (!calm && age < 430) {
                    c.globalAlpha = Math.max(0, 1 - age / 430) * 0.78;
                    c.strokeStyle = '#fce5ae';
                    c.lineWidth = 2;
                    c.setLineDash([]);
                    c.beginPath();
                    c.ellipse(
                        (local.x + mate.x) / 2,
                        (local.y + mate.y) / 2,
                        24 + age * 0.05,
                        9 + age * 0.024,
                    );
                    c.stroke();
                    c.globalAlpha = 1;
                }
            }
        }
        characters.length = 0;
        frame.forEach((pose, id) => characters.push({ pose, index: byId.get(id) }));
        characters.sort((left, right) => left.pose.y - right.pose.y);
        for (const { pose, index } of characters) {
            const { x, y, cx, cy, dx, dy, fx, fy } = pose;
            const visual = art.people[index];
            const facing =
                Math.abs(fx) > Math.abs(fy) ? (fx < 0 ? 'left' : 'right') : fy < 0 ? 'up' : 'down';
            const stride = dx || dy ? Math.round(Math.sin(elapsedMs / 75)) : 0;
            sprite(c, visual.bodies[facing][stride + 1], x, y, spriteSize);
            directions.forEach((direction, j) => {
                const active = direction.x * dx + direction.y * dy > 0;
                c.drawRegion(
                    visual.keys[j][Number(active)],
                    Math.round(x - 30 + j * 15),
                    Math.round(y + 12),
                );
            });
            c.globalAlpha = index === 0 ? 0.9 : 0.47;
            connector(c, x, y - 28, cx + 3, cy - 1, residents[index].color, true);
            c.globalAlpha = index === 0 ? 1 : 0.78;
            sprite(c, visual.cursors[Number(Math.hypot(cx - x, cy - y) > 83)], cx, cy, cursorSize);
            c.globalAlpha = 1;
        }
        characters.length = 0;
        c.drawRegion(art.shade, 0, 0);
        const stats = c.endFrame();
        return {
            drawCalls: stats.drawCalls,
            vertices: stats.vertices,
            textureUploads: stats.textureUploads,
        };
    }
    return {
        draw,
        dispose() {
            if (disposed) return;
            disposed = true;
            c.dispose();
            device.dispose();
        },
    };
}
