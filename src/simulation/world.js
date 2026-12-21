import { contains, walkPath } from './walk-path.js';
import { residents, village } from '../config.js';

const neutral = Object.freeze({ dx: 0, dy: 0 });
const startPose = ({ start: [x, y] }) => ({
    x,
    y,
    cx: x + 26,
    cy: y - 41,
    ...neutral,
    fx: 0,
    fy: -1,
});
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finitePoint = (x, y) => Number.isFinite(x) && Number.isFinite(y);

export class VillageWorld {
    #blocks;
    #entrances;
    #poses;
    #party;
    #selected;
    #input = neutral;
    #actions = [];
    #tick;
    #entryTicks = 0;
    #lockedDoor;
    #visible = true;
    #bounds;
    #path = [];
    #marker = null;
    #approach;

    constructor({ checkpoint, blocks, entrances, bounds }) {
        this.#bounds = bounds;
        this.#blocks = blocks;
        this.#entrances = entrances;
        this.#poses = (checkpoint?.poses ?? residents.map(startPose)).map((pose) => ({
            ...pose,
            ...neutral,
        }));
        this.#party = checkpoint?.party ?? null;
        this.#selected = checkpoint?.selected ?? 1;
        this.#tick = checkpoint?.tick ?? 0;
        // A return restores the feet inside the same doorway. Require a fresh visit.
        if (checkpoint) this.#lockedDoor = this.#doorAtPlayer();
    }

    get tick() {
        return this.#tick;
    }
    get party() {
        return this.#party;
    }
    writeDisplay(write) {
        write(this.#tick, this.#poses);
    }

    setVisible(visible) {
        this.#visible = visible;
        if (!visible) {
            this.#entryTicks = 0;
            this.#path = [];
        }
    }

    #doorAtPlayer() {
        const { x, y } = this.#poses[0];
        return this.#entrances.find(({ door }) =>
            this.#bounds
                ? Math.hypot(x - door.x - door.width / 2, y - door.y - door.height / 2) <=
                  door.width / 2
                : contains(door, x, y),
        );
    }

    #advanceEntry(events, clock, moved) {
        const entry = this.#doorAtPlayer();
        if (this.#lockedDoor !== entry) this.#lockedDoor = undefined;
        if (!entry || moved || this.#lockedDoor || !this.#visible) {
            if (this.#entryTicks) events.push({ type: 'entry-cancel' });
            this.#entryTicks = 0;
            return;
        }
        const elapsed = clock.tickToMs(++this.#entryTicks);
        if (elapsed >= village.entryDelayMs) {
            this.#lockedDoor = entry;
            this.#entryTicks = 0;
            events.push({ type: 'enter', id: entry.id });
        } else {
            events.push({
                type: 'entry-progress',
                id: entry.id,
                progress: elapsed / village.entryDelayMs,
            });
        }
    }

    setInput(input) {
        if (finitePoint(input?.dx, input?.dy)) this.#input = input;
    }
    releaseInput() {
        this.#input = neutral;
        this.#path = [];
    }
    select({ residentIndex, portalId, target, x, y, pointerType }) {
        if (finitePoint(x, y))
            this.#actions.push({ residentIndex, portalId, target, x, y, pointerType });
    }
    setParty(attached) {
        this.#actions.push({ attached });
    }
    checkpoint() {
        return {
            tick: this.#tick,
            party: this.#party,
            selected: this.#selected,
            poses: this.#poses.map((pose) => ({ ...pose, ...neutral })),
        };
    }

    #stepActor(pose, command, distance, routed = false) {
        // AI and human move through this exact same input contract.
        pose.dx = clamp(command.dx, -1, 1);
        pose.dy = clamp(command.dy, -1, 1);
        if (finitePoint(command.cx, command.cy)) {
            pose.cx = command.cx;
            pose.cy = command.cy;
        }
        const length = Math.max(1, Math.hypot(pose.dx, pose.dy));
        if (pose.dx || pose.dy) {
            pose.fx = pose.dx / length;
            pose.fy = pose.dy / length;
        }
        const { left, right, top, bottom } = this.#bounds ?? village.bounds;
        const x = clamp(pose.x + (pose.dx / length) * distance, left, right);
        const y = clamp(pose.y + (pose.dy / length) * distance, top, bottom);
        // A planned segment is already clear. Axis sliding here would skew it at corners.
        if (routed) {
            pose.x = x;
            pose.y = y;
            return;
        }
        // Resolve each axis separately so diagonal input slides along walls.
        if (!this.#blocks.some((rect) => contains(rect, x, pose.y))) pose.x = x;
        if (!this.#blocks.some((rect) => contains(rect, pose.x, y))) pose.y = y;
    }

    #aiInput(index, timeMs) {
        const pawn = this.#poses[index];
        const [player] = this.#poses;
        const { wander, cursor, followGapPx, stopRadiusPx } = village;
        const follows = this.#party === index;
        const x = follows
            ? player.x - player.fy * followGapPx
            : wander.x + Math.sin(timeMs / wander.xMs + index * 2) * wander.radiusXPx;
        const y = follows
            ? player.y + player.fx * followGapPx
            : wander.y + Math.cos(timeMs / wander.yMs + index) * wander.radiusYPx;
        const distance = Math.hypot(x - pawn.x, y - pawn.y);
        return {
            dx: distance > stopRadiusPx ? (x - pawn.x) / distance : 0,
            dy: distance > stopRadiusPx ? (y - pawn.y) / distance : 0,
            cx: pawn.x + Math.sin(timeMs / cursor.xMs + index) * cursor.radiusXPx,
            cy: pawn.y - cursor.liftPx + Math.cos(timeMs / cursor.yMs + index) * cursor.radiusYPx,
        };
    }

    #takeActions() {
        const events = [];
        for (const action of this.#actions.splice(0)) {
            const before = this.#party;
            if ('attached' in action) {
                this.#party = action.attached ? (this.#party ?? this.#selected) : null;
            } else {
                // Use the object picked at the displayed pose, even if the next
                // simulation tick moves another resident over the same location.
                const { residentIndex, portalId, x, y } = action;
                if (
                    Number.isInteger(residentIndex) &&
                    residentIndex > 0 &&
                    residentIndex < this.#poses.length
                ) {
                    this.#selected = residentIndex;
                    this.#party ??= residentIndex;
                } else {
                    const entry = this.#entrances.find((e) => e.id === portalId);
                    const target = entry
                        ? {
                              portalId: entry.id,
                              x: entry.door.x + entry.door.width / 2,
                              y: entry.door.y + entry.door.height / 2,
                          }
                        : action.target;
                    if (!finitePoint(target?.x, target?.y)) continue;
                    this.#path = walkPath(
                        this.#poses[0],
                        target,
                        this.#bounds ?? village.bounds,
                        this.#blocks,
                    );
                    if (!this.#path.length) continue;
                    if (entry) this.#lockedDoor = undefined;
                }
                if (action.pointerType === 'touch')
                    events.push({ type: 'touch-interaction', x, y });
            }
            if (this.#party !== before) events.push({ type: 'party', member: this.#party });
        }
        return events;
    }

    // A click gives an explicit destination. With direct controls only warm a
    // door in the immediate path, never every nearby building.
    #updateApproach(events, player, marker) {
        let entry;
        if (this.#visible && !this.#bounds) {
            entry = marker?.portalId ?? this.#doorAtPlayer()?.id;
            if (!entry && !marker && (player.dx || player.dy)) {
                entry = this.#entrances.find(({ door }) => {
                    const dx = door.x + door.width / 2 - player.x;
                    const dy = door.y + door.height / 2 - player.y;
                    const ahead = dx * player.fx + dy * player.fy;
                    const lateral = Math.abs(dx * player.fy - dy * player.fx);
                    return (
                        ahead > 0 &&
                        ahead <= village.speedPxPerSecond &&
                        lateral <=
                            (door.width * Math.abs(player.fy) + door.height * Math.abs(player.fx)) /
                                2
                    );
                })?.id;
            }
        }
        if (entry === this.#lockedDoor?.id) entry = undefined;
        if (entry !== this.#approach) {
            this.#approach = entry;
            events.push({ type: 'approach', id: entry });
        }
    }

    advance(clock) {
        const events = this.#takeActions();
        const timeMs = clock.tickToMs(++this.#tick);
        const distance = (village.speedPxPerSecond * clock.stepMs) / 1000;
        const inputs = this.#poses.map((_, i) =>
            i === 0 ? this.#input : this.#aiInput(i, timeMs),
        );
        const player = this.#poses[0];
        if (!this.#visible || this.#input.dx || this.#input.dy) this.#path = [];
        const waypoint = this.#path[0];
        if (waypoint) {
            const dx = waypoint.x - player.x,
                dy = waypoint.y - player.y;
            const length = Math.hypot(dx, dy);
            const step = Math.max(distance, length);
            inputs[0] = { ...this.#input, dx: dx / step, dy: dy / step };
            if (length <= distance) this.#path.shift();
        }
        const marker = this.#path.at(-1) ?? null;
        if (marker !== this.#marker) {
            this.#marker = marker;
            events.push({ type: 'destination', point: marker });
        }
        const oldX = player.x,
            oldY = player.y;
        this.#poses.forEach((pose, i) =>
            this.#stepActor(pose, inputs[i], distance, i === 0 && !!waypoint),
        );
        this.#updateApproach(events, player, marker);
        this.#advanceEntry(events, clock, player.x !== oldX || player.y !== oldY);
        if (this.#party !== null) {
            const mate = this.#poses[this.#party];
            if (
                Math.hypot(mate.x - player.x, mate.y - player.y) <=
                village.followGapPx + village.stopRadiusPx
            ) {
                mate.fx = player.fx;
                mate.fy = player.fy;
            }
        }
        return events;
    }
}
