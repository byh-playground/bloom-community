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

// One canvas serves every scene, so its WebGL context is a single slot:
// dispose loses it (freeing the slot while a game document runs) and the
// next renderer restores it. A lost context cannot be recreated in place —
// getContext returns the same lost context — so restoration must complete
// before createRenderer runs again.
const contextRecords = new WeakMap();
function contextRecord(canvas, gl) {
    let record = contextRecords.get(canvas);
    if (!record) {
        record = { ext: null, lostSeen: true, lostWaiters: [], restoredWaiters: [] };
        contextRecords.set(canvas, record);
        canvas.addEventListener('webglcontextlost', (event) => {
            // Without preventDefault, restoreContext() can never bring the
            // context back on this canvas.
            event.preventDefault();
            record.lostSeen = true;
            for (const resolve of record.lostWaiters.splice(0)) resolve();
        });
        canvas.addEventListener('webglcontextrestored', () => {
            for (const resolve of record.restoredWaiters.splice(0)) resolve();
        });
    }
    if (gl) record.ext ??= gl.getExtension('WEBGL_lose_context');
    return record;
}
function loseRendererContext(canvas) {
    const record = contextRecords.get(canvas);
    const gl = canvas.getContext('webgl2');
    if (!record?.ext || !gl || gl.isContextLost()) return;
    record.lostSeen = false;
    record.ext.loseContext();
}
export async function restoreRendererContext(canvas) {
    const record = contextRecords.get(canvas);
    if (!record?.ext) return;
    const gl = canvas.getContext('webgl2');
    if (!gl?.isContextLost()) return;
    const deadline = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('WebGL context restore timed out')), 5000),
    );
    // restoreContext() before the lost event is dispatched leaves the
    // context lost even though a restored event fires (verified in
    // Chromium), so wait for the event first.
    if (!record.lostSeen)
        await Promise.race([new Promise((resolve) => record.lostWaiters.push(resolve)), deadline]);
    const restored = new Promise((resolve) => record.restoredWaiters.push(resolve));
    record.ext.restoreContext();
    await Promise.race([restored, deadline]);
}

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

function drawHands(c, { right, project }, localEntry, mateEntry, side, age, calm) {
    const local = localEntry.pose;
    const mate = mateEntry.pose;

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

function drawBadge(c, x, y, local, ready) {
    c.fillStyle = local ? '#ffdf81' : '#1e2e39ea';
    c.beginPath();
    c.ellipse(x, y, local ? 10 : 8, local ? 10 : 8);
    c.fill();
    c.fillStyle = ready ? '#71ffc6' : '#322841';
    c.beginPath();
    c.ellipse(x, y, 7, 7);
    c.fill();
    c.setLineDash([]);
    c.lineWidth = 2;
    c.strokeStyle = ready ? '#103932' : '#ffdf81';
    c.beginPath();
    c.moveTo(x - 4, y);
    if (ready) {
        c.lineTo(x - 1, y + 3);
        c.lineTo(x + 4, y - 3);
    } else c.lineTo(x + 4, y);
    c.stroke();
}

function padLabel(camera, pad) {
    if (pad.surface !== 'ready') {
        const at = camera.project(pad.x, pad.y + pad.radius + 3, 0);
        return { x: at.x, y: at.y + 8 };
    }
    // Keep the prompt clear of the player arriving on the central walkway.
    const at = camera.project(pad.x, pad.y, 0);
    return { x: Math.min(camera.width - 43, at.x + pad.radius * at.scale + 44), y: at.y };
}

export function createRenderer(canvas, residents, map) {
    // Use a single depth sample per pixel. Resolving MSAA at the thin roof
    // edges produced different coverage even at identical camera poses.
    // Labels only depend on seat index. Joining does not rebuild the world, programs or atlas.
    const base = residents.filter(({ seatIndex }) => seatIndex === undefined);
    const readyPad = map.portals.find((p) => p.surface === 'ready');
    const labels = base.concat(seatLabels);
    const device = new WebGLDevice(canvas, {
        antialias: false,
        textureAtlas: villageAtlas(map.portals, labels),
    });
    contextRecord(canvas, device.gl);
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
        loseRendererContext(canvas);
        throw error;
    }
    const byId = new Map();
    const characters = [];
    let shapes, gait;
    function setResidents(next) {
        residents = next;
        characters.length = 0; // Do not hit-test an old index before the next matching pose frame.
        byId.clear();
        residents.forEach(({ id }, i) => byId.set(id, i));
        shapes = residents.map(({ avatar }) => sculptAvatar(avatar));
        gait = createLocomotion();
    }
    setResidents(residents);
    let disposed = false;
    // Bake the visible base residents now and spread the seat labels over
    // the next frames; draw() skips labels that are not baked yet.
    art.bakePeople(0, base.length);
    let bakeCursor = base.length;
    const bakeStep = () => {
        if (disposed || bakeCursor >= labels.length) return;
        art.bakePeople(bakeCursor, bakeCursor + 4);
        bakeCursor += 4;
        if (bakeCursor < labels.length) requestAnimationFrame(bakeStep);
    };
    if (bakeCursor < labels.length) requestAnimationFrame(bakeStep);
    let lastParty = null;
    let joinedAtMs = -Infinity;
    const spin = (x, y, r) => ({ x: x * r.x + y * r.y, y: -x * r.y + y * r.x });
    const calm = globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function draw(
        frame,
        party,
        camera,
        { pointerType, touchRing, destination, nowMs, chains = [], readyIds, group = false },
    ) {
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
        const toggle = art.ready?.[Number(readyIds?.has(residents[0].id) === true)];
        if (toggle) {
            const centre = project(readyPad.x, readyPad.y);
            const r = (centre.scale * readyPad.radius * toggle.pad.width) / 62;
            const h = r * Math.sin(camera.pitch);
            c.drawRegion(toggle.pad, centre.x - r, centre.y - h, 2 * r, 2 * h);
        }
        characters.length = 0;
        frame.forEach((pose, id) => {
            const index = byId.get(id);
            if (index === undefined) return;
            if (map.indoor && index !== 0) {
                const visible = group ? residents[index].seatIndex !== undefined : index === party;
                if (!visible) return;
            }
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
        if (group && localEntry) {
            const { x, y, scale } = localEntry.foot;
            const r = (localEntry.shape.rx + 5) * residentScale * scale;
            c.beginPath();
            c.ellipse(x, y, r, r * 0.43);
            c.lineWidth = 2.5;
            c.setLineDash([]);
            c.strokeStyle = '#ffdf81';
            c.stroke();
        }
        if (party !== lastParty) {
            if (party !== null) joinedAtMs = elapsedMs;
            lastParty = party;
        }

        let handLinks = 0;
        if (
            !group &&
            localEntry &&
            party !== null &&
            !chains.some((chain) => chain.includes(localEntry.gear.id))
        ) {
            const partner = characters.find((e) => e.index === party);
            if (partner) {
                drawHands(
                    c,
                    camera,
                    localEntry,
                    partner,
                    partner.foot.x >= localEntry.foot.x ? 1 : -1,
                    elapsedMs - joinedAtMs,
                    calm,
                );
                handLinks++;
            }
        }
        if (!map.indoor && chains.length) {
            const entries = new Map(characters.map((e) => [e.gear.id, e]));
            for (const chain of chains) {
                let priorSide;
                for (let i = 1; i < chain.length; i++) {
                    const a = entries.get(chain[i - 1]),
                        b = entries.get(chain[i]);
                    if (!a || !b) {
                        priorSide = undefined;
                        continue;
                    }
                    // Each interior link uses the hand opposite the previous attachment.
                    const side = priorSide ?? (b.foot.x >= a.foot.x ? 1 : -1);
                    priorSide = side;
                    const local = a === localEntry || b === localEntry;
                    drawHands(
                        c,
                        camera,
                        a,
                        b,
                        side,
                        local ? elapsedMs - joinedAtMs : Infinity,
                        calm,
                    );
                    handLinks++;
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
                const anchor = padLabel(camera, portal);
                c.drawRegion(
                    portal === readyPad ? toggle.sign : art.signs[i],
                    Math.round(anchor.x - 72),
                    Math.round(anchor.y - (portal === readyPad ? 13 : 10)),
                );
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
        const readyAnchor = readyPad ? padLabel(camera, readyPad) : null;
        const visibleResidents = characters.length;
        let readyChecks = 0;
        if (group && localEntry) {
            characters.splice(characters.indexOf(localEntry), 1);
            characters.push(localEntry);
        }
        for (const { pose, index, swing, foot, input } of characters) {
            if (foot.depth < 60 || (index !== 0 && world.hidden(camera, pose))) continue;
            const { x, y, cx, cy } = pose,
                visual =
                    art.people[
                        residents[index].seatIndex === undefined
                            ? index
                            : base.length + residents[index].seatIndex
                    ];
            const head = project(x, y, (-swing.headY + 21) * residentScale);
            // A visitor standing beside the pad can cover its action with a name or check.
            if (
                readyAnchor &&
                Math.abs(head.x - readyAnchor.x) < 76 &&
                Math.abs(head.y - 10 - readyAnchor.y) < 24
            ) {
                head.y = readyAnchor.y - 15;
            }
            const ready = group && readyIds?.has(residents[index].id);
            if (visual && (!group || index === 0 || visibleResidents <= 8))
                sprite(c, visual.label, head.x, head.y + 51, residentLabelSize);
            if (group && (ready || index === 0)) {
                if (ready) readyChecks++;
                drawBadge(
                    c,
                    head.x + (index === 0 ? 19 : visibleResidents <= 8 ? 23 : 0),
                    head.y - 10,
                    index === 0,
                    ready,
                );
            }
            if (visual && !map.indoor && (index !== 0 || !occluded))
                directions.forEach(({ x: dx, y: dy }, j) => {
                    const held = dx * input.x + dy * input.y > 0.25;
                    c.drawRegion(
                        visual.keys[j][Number(held)],
                        Math.round(foot.x - 30 + j * 15),
                        Math.round(foot.y + 6),
                    );
                });
            if (!visual || map.indoor || (index === 0 && pointerType === 'touch')) continue;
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
            readyChecks,
            handLinks,
            readyLabel: toggle?.name,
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
                const label = padLabel(camera, p);
                return (
                    Math.hypot(p.x - point.x, p.y - point.y) <= p.radius + 3 ||
                    (Math.abs(label.x - x) < 45 && Math.abs(label.y - y) < 14)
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
            loseRendererContext(canvas);
        },
    };
}
