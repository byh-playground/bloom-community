import { contains, walkPath } from './walk-path.js';
import { residents, village } from '../config.js';

const lengthOf = (x, y) => Math.sqrt(x * x + y * y);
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

function stepActor(map, pose, command, distance, routed = false) {
    // AI and human move through this exact same input contract.
    pose.dx = clamp(command.dx, -1, 1);
    pose.dy = clamp(command.dy, -1, 1);
    if (finitePoint(command.cx, command.cy)) {
        pose.cx = command.cx;
        pose.cy = command.cy;
    }
    const length = Math.max(1, lengthOf(pose.dx, pose.dy));
    if (pose.dx || pose.dy) {
        pose.fx = pose.dx / length;
        pose.fy = pose.dy / length;
    }
    const { left, right, top, bottom } = map.bounds ?? village.bounds;
    const x = clamp(pose.x + (pose.dx / length) * distance, left, right);
    const y = clamp(pose.y + (pose.dy / length) * distance, top, bottom);
    // A planned segment is already clear. Axis sliding here would skew it at corners.
    if (routed) {
        pose.x = x;
        pose.y = y;
        return;
    }
    // Resolve each axis separately so diagonal input slides along walls.
    if (!map.blocks.some((rect) => contains(rect, x, pose.y))) pose.x = x;
    if (!map.blocks.some((rect) => contains(rect, pose.x, y))) pose.y = y;
}

// A polynomial wave keeps AI target coordinates identical across browser math libraries.
function wave(phase) {
    const turn = phase / (2 * Math.PI);
    const x = 2 * (turn - Math.floor(turn + 0.5));
    const y = 4 * x * (1 - Math.abs(x));
    return y + 0.225 * (y * Math.abs(y) - y);
}
function direction(pawn, x, y) {
    const dx = x - pawn.x,
        dy = y - pawn.y;
    const distance = lengthOf(dx, dy);
    return distance > village.stopRadiusPx ? { dx: dx / distance, dy: dy / distance } : neutral;
}
function follow(pawn, leader) {
    return direction(
        pawn,
        leader.x - leader.fy * village.followGapPx,
        leader.y + leader.fx * village.followGapPx,
    );
}
export function createVillagers(checkpoint) {
    return residents.slice(1).map((resident, i) => ({
        ...(checkpoint?.poses[i + 1] ?? startPose(resident)),
        ...neutral,
    }));
}
export function advanceVillagers(map, villagers, players, clock, tick) {
    const timeMs = clock.tickToMs(tick);
    const { wander, cursor } = village;
    villagers.forEach((pawn, i) => {
        const index = i + 1;
        const leader = players.find((player) => player.party === index)?.pose;
        const movement = leader
            ? follow(pawn, leader)
            : direction(
                  pawn,
                  wander.x + wave(timeMs / wander.xMs + index * 2) * wander.radiusXPx,
                  wander.y + wave(timeMs / wander.yMs + index + Math.PI / 2) * wander.radiusYPx,
              );
        stepActor(
            map,
            pawn,
            {
                ...movement,
                cx: pawn.x + wave(timeMs / cursor.xMs + index) * cursor.radiusXPx,
                cy:
                    pawn.y -
                    cursor.liftPx +
                    wave(timeMs / cursor.yMs + index + Math.PI / 2) * cursor.radiusYPx,
            },
            (village.speedPxPerSecond * clock.stepMs) / 1000,
        );
        if (
            leader &&
            lengthOf(pawn.x - leader.x, pawn.y - leader.y) <=
                village.followGapPx + village.stopRadiusPx
        ) {
            pawn.fx = leader.fx;
            pawn.fy = leader.fy;
        }
    });
}

export class VillagePlayer {
    #pose;
    #map;
    #party;
    #selected;
    #input = neutral;
    #actions = [];

    #entryTicks = 0;
    #lockedDoor;
    #visible = true;
    #path = [];
    #marker = null;
    #approach;

    constructor(map, checkpoint, state) {
        this.#map = map;
        this.#pose = state
            ? { ...state.pose }
            : { ...(checkpoint?.poses[0] ?? startPose(residents[0])), ...neutral };
        this.#party = state?.party ?? checkpoint?.party ?? null;
        this.#selected = state?.selected ?? checkpoint?.selected ?? 1;
        if (state) {
            this.#input = { ...state.input };
            this.#entryTicks = state.entryTicks;
            this.#visible = state.visible;
            this.#path = state.path.map((point) => ({ ...point }));
            this.#marker = this.#path.at(-1) ?? null;
            this.#approach = state.approach ?? undefined;
            this.#lockedDoor = this.#map.entrances.find((entry) => entry.id === state.lockedDoor);
        } else if (checkpoint) this.#lockedDoor = this.#doorAtPlayer();
    }

    save() {
        return {
            pose: { ...this.#pose },
            party: this.#party,
            selected: this.#selected,
            input: { ...this.#input },
            entryTicks: this.#entryTicks,
            visible: this.#visible,
            path: this.#path.map((point) => ({ ...point })),
            approach: this.#approach ?? null,
            lockedDoor: this.#lockedDoor?.id ?? null,
        };
    }
    get pose() {
        return this.#pose;
    }
    get party() {
        return this.#party;
    }
    get controlling() {
        return !!(this.#input.dx || this.#input.dy || this.#path.length);
    }

    setVisible(visible) {
        this.#visible = visible;
        if (!visible) {
            this.#entryTicks = 0;
            this.releaseInput();
        }
    }

    #doorAtPlayer() {
        const { x, y } = this.#pose;
        return this.#map.entrances.find(({ door }) =>
            this.#map.bounds
                ? lengthOf(x - door.x - door.width / 2, y - door.y - door.height / 2) <=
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
        if (this.#visible && finitePoint(input?.dx, input?.dy)) this.#input = input;
    }
    releaseInput() {
        this.#input = neutral;
        this.#path = [];
    }
    select({ residentIndex, portalId, target, x, y, pointerType }) {
        if (finitePoint(x, y))
            this.#actions.push({ residentIndex, portalId, target, x, y, pointerType });
    }
    clearParty() {
        this.#party = null;
    }
    setParty(attached) {
        this.#actions.push({ attached });
    }
    checkpoint(tick, villagers) {
        return {
            tick,
            party: this.#party,
            selected: this.#selected,
            poses: [this.#pose, ...villagers].map((pose) => ({ ...pose, ...neutral })),
        };
    }

    #takeActions(canJoin) {
        const events = [];
        for (const action of this.#actions.splice(0)) {
            const before = this.#party;
            if ('attached' in action) {
                this.#party =
                    action.attached && canJoin(this.#selected)
                        ? (this.#party ?? this.#selected)
                        : null;
            } else {
                // Use the object picked at the displayed pose, even if the next
                // simulation tick moves another resident over the same location.
                const { residentIndex, portalId, x, y } = action;
                if (
                    Number.isInteger(residentIndex) &&
                    residentIndex > 0 &&
                    residentIndex < residents.length
                ) {
                    this.#selected = residentIndex;
                    if (canJoin(residentIndex)) this.#party ??= residentIndex;
                } else {
                    const entry = this.#map.entrances.find((e) => e.id === portalId);
                    const target = entry
                        ? {
                              portalId: entry.id,
                              x: entry.door.x + entry.door.width / 2,
                              y: entry.door.y + entry.door.height / 2,
                          }
                        : action.target;
                    if (!finitePoint(target?.x, target?.y)) continue;
                    this.#path = walkPath(
                        this.#pose,
                        target,
                        this.#map.bounds ?? village.bounds,
                        this.#map.blocks,
                    );
                    if (!this.#path.length) continue;
                    if (entry && !entry.toggle) this.#lockedDoor = undefined;
                }
                if (action.pointerType === 'touch')
                    events.push({ type: 'touch-interaction', x, y });
            }
            if (this.#party !== before) events.push({ type: 'party', member: this.#party });
        }
        return events;
    }

    // A click gives an explicit destination. With direct controls only warm a
    // door in the immediate path, never every nearby building. The corridor
    // reaches two seconds ahead so preparation boots while walking instead
    // of stacking onto room entry.
    #updateApproach(events, player, marker) {
        let entry;
        if (this.#visible && !this.#map.bounds) {
            entry = marker?.portalId ?? this.#doorAtPlayer()?.id;
            if (!entry && !marker && (player.dx || player.dy)) {
                entry = this.#map.entrances.find(({ door }) => {
                    const dx = door.x + door.width / 2 - player.x;
                    const dy = door.y + door.height / 2 - player.y;
                    const ahead = dx * player.fx + dy * player.fy;
                    const lateral = Math.abs(dx * player.fy - dy * player.fx);
                    return (
                        ahead > 0 &&
                        ahead <= village.speedPxPerSecond * 2 &&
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

    advance(clock, leader, canJoin = () => true) {
        const events = this.#takeActions(canJoin);
        const distance = (village.speedPxPerSecond * clock.stepMs) / 1000;
        let input = this.#input;
        const player = this.#pose;
        if (!this.#visible || this.#input.dx || this.#input.dy) this.#path = [];
        const waypoint = this.#path[0];
        if (waypoint) {
            const dx = waypoint.x - player.x,
                dy = waypoint.y - player.y;
            const length = lengthOf(dx, dy);
            const step = Math.max(distance, length);
            input = { ...this.#input, dx: dx / step, dy: dy / step };
            if (length <= distance) this.#path.shift();
        }
        const following = leader && !waypoint && !this.controlling && this.#visible;
        if (following) {
            const [next] = walkPath(
                player,
                leader,
                this.#map.bounds ?? village.bounds,
                this.#map.blocks,
            );
            if (next) {
                const dx = next.x - player.x,
                    dy = next.y - player.y;
                const gap = next === leader ? village.followGapPx : 0;
                const length = lengthOf(dx, dy);
                const scale =
                    length > gap ? Math.min(distance, length - gap) / (distance * length) : 0;
                input = { ...this.#input, dx: dx * scale, dy: dy * scale };
            }
        }
        const marker = this.#path.at(-1) ?? null;
        if (marker !== this.#marker) {
            this.#marker = marker;
            events.push({ type: 'destination', point: marker });
        }
        const oldX = player.x,
            oldY = player.y;
        stepActor(this.#map, player, input, distance, !!waypoint || !!following);
        // Following a partner is not consent to open a game on this device.
        if (following && (oldX !== player.x || oldY !== player.y))
            this.#lockedDoor = this.#doorAtPlayer();
        this.#updateApproach(events, player, marker);
        this.#advanceEntry(events, clock, player.x !== oldX || player.y !== oldY);
        return events;
    }
}

export class VillageWorld {
    #player;
    #tick;
    #villagers;
    #map;
    constructor(map) {
        this.#player = new VillagePlayer(map, map.checkpoint);
        this.#tick = map.checkpoint?.tick ?? 0;
        this.#villagers = createVillagers(map.checkpoint);
        this.#map = map;
    }
    setInput(input) {
        this.#player.setInput(input);
    }
    releaseInput() {
        this.#player.releaseInput();
    }
    select(action) {
        this.#player.select(action);
    }
    setParty(attached) {
        this.#player.setParty(attached);
    }
    setVisible(visible) {
        this.#player.setVisible(visible);
    }
    get party() {
        return this.#player.party;
    }
    get tick() {
        return this.#tick;
    }
    writeDisplay(write) {
        write(this.#tick, [this.#player.pose, ...this.#villagers]);
    }
    checkpoint() {
        return this.#player.checkpoint(this.#tick, this.#villagers);
    }
    advance(clock) {
        const events = this.#player.advance(clock);
        advanceVillagers(this.#map, this.#villagers, [this.#player], clock, ++this.#tick);
        return events;
    }
}
