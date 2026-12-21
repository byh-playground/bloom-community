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

function contains(rect, x, y) {
    return x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;
}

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
    #destination;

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
            this.#destination = undefined;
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
    }
    select({ residentIndex, portalId, x, y, pointerType }) {
        if (finitePoint(x, y)) this.#actions.push({ residentIndex, portalId, x, y, pointerType });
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

    #stepActor(pose, command, distance) {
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
                } else if (this.#entrances.some((entry) => entry.id === portalId)) {
                    if (this.#bounds) {
                        this.#destination = this.#entrances.find((e) => e.id === portalId).door;
                        this.#lockedDoor = undefined;
                    } else events.push({ type: 'entry-hint', id: portalId });
                } else continue;
                if (action.pointerType === 'touch')
                    events.push({ type: 'touch-interaction', x, y });
            }
            if (this.#party !== before) events.push({ type: 'party', member: this.#party });
        }
        return events;
    }

    advance(clock) {
        const events = this.#takeActions();
        const timeMs = clock.tickToMs(++this.#tick);
        const distance = (village.speedPxPerSecond * clock.stepMs) / 1000;
        const inputs = this.#poses.map((_, i) =>
            i === 0 ? this.#input : this.#aiInput(i, timeMs),
        );
        const player = this.#poses[0];
        if (this.#input.dx || this.#input.dy) this.#destination = undefined;
        if (this.#destination) {
            const door = this.#destination;
            const dx = door.x + door.width / 2 - player.x,
                dy = door.y + door.height / 2 - player.y;
            const length = Math.hypot(dx, dy);
            if (length < 0.01) this.#destination = undefined;
            else
                inputs[0] = {
                    dx: dx / Math.max(distance, length),
                    dy: dy / Math.max(distance, length),
                };
        }
        const oldX = player.x,
            oldY = player.y;
        this.#poses.forEach((pose, i) => this.#stepActor(pose, inputs[i], distance));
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
