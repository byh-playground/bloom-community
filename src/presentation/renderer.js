import { VectorContext, WebGLDevice } from '../../vendor/rendering.js';
import { directions, portals } from '../config.js';
import { bakeVillage, cursorSize, portalSize, residentLabelSize, spriteSize } from './art.js';
import { avatarHand } from './avatar-art.js';
import { createLocomotion } from './locomotion.js';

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

export function createRenderer(canvas, residents) {
    const device = new WebGLDevice(canvas);
    let c, art;
    try {
        c = new VectorContext(device);
        art = bakeVillage(device.textureAtlas, residents);
    } catch (error) {
        c?.dispose();
        device.dispose();
        throw error;
    }
    const byId = new Map(residents.map(({ id }, i) => [id, i]));
    const characters = [];
    const gait = createLocomotion();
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

        characters.length = 0;
        frame.forEach((pose, id) => {
            const index = byId.get(id);
            if (index === undefined) return;
            characters.push({ pose, index, motion: gait.sample(id, pose, elapsedMs) });
        });
        const localEntry = characters.find(({ index }) => index === 0);
        if (party !== lastParty) {
            if (party !== null) joinedAtMs = elapsedMs;
            lastParty = party;
        }
        if (party !== null) {
            const mateEntry = characters.find(({ index }) => index === party);
            if (localEntry && mateEntry) {
                const local = localEntry.pose;
                const mate = mateEntry.pose;
                const side = mate.x >= local.x ? 1 : -1;
                const socket = (entry, hand) =>
                    avatarHand(
                        residents[entry.index].avatar,
                        entry.motion.facing,
                        entry.motion.frame,
                        hand,
                    );
                const from = socket(localEntry, side);
                const to = socket(mateEntry, -side);
                const ax = Math.round(local.x - spriteSize.originX) + from.x;
                const ay = Math.round(local.y - spriteSize.originY) + from.y;
                const bx = Math.round(mate.x - spriteSize.originX) + to.x;
                const by = Math.round(mate.y - spriteSize.originY) + to.y;
                connector(
                    c,
                    ax,
                    ay,
                    bx,
                    by,
                    '#efcc91',
                    Math.hypot(local.x - mate.x, local.y - mate.y) > 56,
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
        characters.sort((left, right) => left.pose.y - right.pose.y);
        for (const { pose, index, motion } of characters) {
            const { x, y, cx, cy, dx, dy } = pose;
            const visual = art.people[index];
            sprite(c, visual.bodies[motion.facing][motion.frame + 1], x, y, spriteSize);
            sprite(c, visual.label, x, y, residentLabelSize);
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
            avatarPose: localEntry && {
                facing: localEntry.motion.facing,
                frame: localEntry.motion.frame,
                recipe: residents[0].avatar.id,
            },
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
