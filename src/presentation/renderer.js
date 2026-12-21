import { createLens } from './lens.js';
import { createWorldPass } from './world-pass.js';
import { pick } from './picking.js';
import { VectorContext, WebGLDevice } from '../../vendor/rendering.js';
import { directions, residentScale, village } from '../config.js';
import { villageAtlas, bakeVillage, cursorSize, residentLabelSize } from './art.js';
import { handSocket, residentPose, sculptAvatar } from './avatar-art.js';
import { createMascotPass } from './mascot-pass.js';
import { seatLabels } from './resident-appearance.js';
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

const touchRingStyle = { durationMs: 500, radiusPx: 12, widthPx: 3 };

function drawTouchRing(c, touchRing, nowMs, color, calm) {
    if (!touchRing) return false;
    const ageMs = Math.max(0, nowMs - touchRing.startedAtMs);
    if (ageMs >= touchRingStyle.durationMs) return false;
    const progress = ageMs / touchRingStyle.durationMs;
    c.globalAlpha = 1 - progress;
    c.strokeStyle = color;
    c.lineWidth = touchRingStyle.widthPx;
    c.setLineDash([]);
    c.beginPath();
    c.ellipse(
        touchRing.x,
        touchRing.y,
        touchRingStyle.radiusPx * (calm ? 1 : 1 + progress),
        touchRingStyle.radiusPx * (calm ? 1 : 1 + progress),
    );
    c.stroke();
    c.globalAlpha = 1;
    return true;
}

export function createRenderer(canvas, residents, map) {
    // Use a single depth sample per pixel. Resolving MSAA at the thin roof
    // edges produced different coverage even at identical camera poses.
    // Labels only depend on seat index. Joining does not rebuild the world, programs or atlas.
    const base = residents.filter(({ seatIndex }) => seatIndex === undefined);
    const labels = map.indoor ? residents : base.concat(seatLabels);
    const device = new WebGLDevice(canvas, {
        antialias: false,
        textureAtlas: villageAtlas(map.portals, labels),
    });
    let c, art, mascots, world, lens;
    try {
        c = new VectorContext(device);
        world = createWorldPass(device, map);
        lens = createLens(device);
        art = bakeVillage(device.textureAtlas, labels, map);
        mascots = createMascotPass(device, labels.length);
    } catch (error) {
        c?.dispose();
        device.dispose();
        throw error;
    }
    const byId = new Map();
    const characters = [];
    let shapes, visuals, gait;
    function setResidents(next) {
        residents = next;
        characters.length = 0; // Do not hit-test an old index before the next matching pose frame.
        byId.clear();
        residents.forEach(({ id }, i) => byId.set(id, i));
        shapes = residents.map(({ avatar }) => sculptAvatar(avatar));
        visuals = residents.map(
            ({ seatIndex }, i) =>
                art.people[map.indoor || seatIndex === undefined ? i : base.length + seatIndex],
        );
        gait = createLocomotion();
    }
    setResidents(residents);
    let disposed = false;
    let lastParty = null;
    let joinedAtMs = -Infinity;
    const spin = (x, y, r) => ({ x: x * r.x + y * r.y, y: -x * r.y + y * r.x });
    const calm = globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function draw(frame, party, camera, { pointerType, touchRing, destination, nowMs }) {
        if (disposed) return null;
        const elapsedMs = frame.timeMs;
        if (
            !c.beginFrame({
                clearColor: map.indoor ? [0.086, 0.062, 0.14, 1] : [0.98, 0.84, 0.65, 1],
            })
        )
            return null;
        const occluded = world.ground(camera, frame.sample(residents[0].id, 0));
        const { dpr, right, project } = camera;
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        characters.length = 0;
        frame.forEach((pose, id) => {
            const index = byId.get(id);
            if (index === undefined || (map.indoor && index !== 0 && index !== party)) return;
            const facing = spin(pose.fx, pose.fy, right);
            const motion = gait.sample(
                id,
                { x: pose.x, y: pose.y, fx: facing.x, fy: facing.y },
                elapsedMs,
            );
            const shape = shapes[index];
            characters.push({
                pose,
                foot: project(pose.x, pose.y),
                input: spin(pose.dx, pose.dy, right),
                index,
                motion,
                shape,
                swing: residentPose(shape, motion),
                gear: residents[index],
            });
        });
        if (destination) {
            const target = project(destination.x, destination.y);
            if (target.depth > 12) {
                const r = target.scale * 10;
                c.beginPath();
                c.ellipse(target.x, target.y, r, r * Math.sin(camera.pitch));
                c.fillStyle = '#ffde863b';
                c.fill();
                c.lineWidth = 2;
                c.strokeStyle = '#ffe597';
                c.stroke();
            }
        }
        // Project a small contact ellipse onto the ground before the actor pass.
        c.fillStyle = '#221b3445';
        for (const { foot, shape } of characters) {
            if (foot.depth < 60) continue;
            c.beginPath();
            c.ellipse(
                foot.x,
                foot.y,
                shape.rx * residentScale * foot.scale,
                0.26 * shape.rx * residentScale * foot.scale,
            );
            c.fill();
        }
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
                const side = mateEntry.foot.x >= localEntry.foot.x ? 1 : -1;
                const from = handSocket(localEntry.swing, side);
                const to = handSocket(mateEntry.swing, -side);
                const { x: ax, y: ay } = project(
                    local.x + right.x * from.x * residentScale,
                    local.y + right.y * from.x * residentScale,
                    -from.y * residentScale,
                );
                const { x: bx, y: by } = project(
                    mate.x + right.x * to.x * residentScale,
                    mate.y + right.y * to.x * residentScale,
                    -to.y * residentScale,
                );
                connector(
                    c,
                    ax,
                    ay,
                    bx,
                    by,
                    '#efcc91',
                    Math.hypot(local.x - mate.x, local.y - mate.y) > 56 * residentScale,
                );
                const age = elapsedMs - joinedAtMs;
                if (!calm && age < 430) {
                    c.globalAlpha = Math.max(0, 1 - age / 430) * 0.78;
                    c.strokeStyle = '#fce5ae';
                    c.lineWidth = 2;
                    c.setLineDash([]);
                    c.beginPath();
                    c.ellipse((ax + bx) / 2, (ay + by) / 2, 24 + age * 0.05, 9 + age * 0.024);
                    c.stroke();
                    c.globalAlpha = 1;
                }
            }
        }
        characters.sort((left, right) => right.foot.depth - left.foot.depth);
        c.flush();
        mascots.draw(characters, camera);
        world.structures();
        for (const [x, y, z] of world.lamps) {
            const point = project(x, y, z);
            if (point.depth < 80 || point.x < -150 || point.x > camera.width + 150) continue;
            const size = Math.min(2, point.scale);
            c.setTransform(dpr * size, 0, 0, dpr * size, point.x * dpr, point.y * dpr);
            c.globalAlpha = 0.85;
            c.drawRegion(art.halo, -64, -64);
        }
        c.globalAlpha = 1;
        c.flush();
        lens.draw(camera);
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        map.portals.forEach((portal, i) => {
            if (map.indoor) {
                const anchor = project(portal.x, portal.y + portal.radius + 3, 0);
                c.drawRegion(art.signs[i], Math.round(anchor.x - 72), Math.round(anchor.y - 2));
                return;
            }
            const point = project(portal.x, portal.y, portal.signHeight ?? 55);
            // Keep signs out of the player's silhouette while passing behind a roof.
            if (
                localEntry &&
                Math.abs(point.x - localEntry.foot.x) < 68 &&
                point.y > localEntry.foot.y - 78 * residentScale * localEntry.foot.scale &&
                point.y < localEntry.foot.y + 20
            )
                return;
            if (point.depth > 60 && point.x > 32 && point.x < camera.width - 32)
                c.drawRegion(art.signs[i], Math.round(point.x - 72), Math.round(point.y - 18));
        });
        const visibleResidents = characters.length;
        for (const { pose, index, swing, foot, input } of characters) {
            if (foot.depth < 60 || (index !== 0 && world.hidden(camera, pose))) continue;
            const { x, y, cx, cy } = pose,
                visual = visuals[index];
            const head = project(x, y, (-swing.headY + 21) * residentScale);
            sprite(c, visual.label, head.x, head.y + 51, residentLabelSize);
            if (!map.indoor && (index !== 0 || !occluded))
                directions.forEach(({ x: dx, y: dy }, j) => {
                    const held = dx * input.x + dy * input.y > 0.25;
                    c.drawRegion(
                        visual.keys[j][Number(held)],
                        Math.round(foot.x - 30 + j * 15),
                        Math.round(foot.y + 6),
                    );
                });
            if (map.indoor || (index === 0 && pointerType === 'touch')) continue;
            const cursor = project(cx, cy);
            if (cursor.depth < 50) continue;
            const body = project(x, y, 26 * residentScale);
            c.globalAlpha = index === 0 ? 0.9 : 0.47;
            connector(c, body.x, body.y, cursor.x + 3, cursor.y - 1, residents[index].color, true);
            c.globalAlpha = index === 0 ? 1 : 0.78;
            sprite(
                c,
                visual.cursors[Number(Math.hypot(cx - x, cy - y) > 83)],
                cursor.x,
                cursor.y,
                cursorSize,
            );
            c.globalAlpha = 1;
        }
        const touchRingVisible = drawTouchRing(c, touchRing, nowMs, residents[0].color, calm);

        const stats = c.endFrame();
        return {
            occluded,
            localPointer: pointerType !== 'touch' ? 'cursor' : touchRingVisible ? 'tap' : 'hidden',
            drawCalls: stats.drawCalls,
            vertices: stats.vertices,
            mascotInstances: visibleResidents,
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
        setResidents,
        pick(camera, x, y) {
            const point = camera.worldPoint(x, y);
            const bounds = map.bounds ?? village.bounds;
            const ground =
                point.x >= bounds.left &&
                point.x <= bounds.right &&
                point.y >= bounds.top &&
                point.y <= bounds.bottom
                    ? { target: point }
                    : null;
            if (!map.indoor) return pick(camera, map.buildings, characters, x, y) ?? ground;
            const pad = map.portals.find((p) => {
                const label = camera.project(p.x, p.y + p.radius + 3, 0);
                return (
                    Math.hypot(p.x - point.x, p.y - point.y) <= p.radius + 3 ||
                    (Math.abs(label.x - x) < 45 && Math.abs(label.y + 8 - y) < 14)
                );
            });
            return pad ? { portalId: pad.id } : ground;
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            lens.dispose();
            world.dispose();
            mascots.dispose();
            c.dispose();
            device.dispose();
        },
    };
}
