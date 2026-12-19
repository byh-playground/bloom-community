import { VectorContext, WebGLDevice } from '../../vendor/rendering.js';
import { directions, H, portals, residents, W } from '../config.js';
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

    function draw(frame, party) {
        if (disposed) return null;
        const elapsedMs = frame.timeMs;
        if (!c.beginFrame({ width: W, height: H, clearColor: [0, 0, 0, 1] })) return null;
        c.drawRegion(art.backdrop, 0, 0);
        const glow = Math.round(1 + Math.sin(elapsedMs / 300));
        portals.forEach((p, i) => sprite(c, art.gates[i][glow], p.x, p.y, portalSize));

        if (party !== null) {
            const local = frame.sample(residents[0].id, 0),
                teammate = frame.sample(residents[party].id, 0);
            if (local && teammate)
                connector(c, local.x, local.y - 12, teammate.x, teammate.y - 12, '#f4d8a0');
        }
        characters.length = 0;
        frame.forEach((pose, id) => characters.push({ pose, index: byId.get(id) }));
        characters.sort((left, right) => left.pose.y - right.pose.y);
        for (const { pose, index } of characters) {
            const { x, y, cx, cy, dx, dy } = pose;
            const visual = art.people[index];
            const bob = dx || dy ? Math.round(Math.sin(elapsedMs / 75) * 2) : 0;
            sprite(c, visual.bodies[bob + 2], x, y, spriteSize);
            directions.forEach((direction, j) => {
                const active = direction.x * dx + direction.y * dy > 0;
                c.drawRegion(
                    visual.keys[j][Number(active)],
                    Math.round(x - 26 + j * 13),
                    Math.round(y + 12),
                );
            });
            connector(c, x, y - 22, cx, cy, residents[index].color, true);
            sprite(c, visual.cursor, cx, cy, cursorSize);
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
