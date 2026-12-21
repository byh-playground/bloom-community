import { tickTime } from '../../vendor/deterministic.js';
import { residents, village } from '../config.js';
import { contains } from './walk-path.js';
import { VillagePlayer, advanceVillagers, createVillagers } from './world.js';

function act(player, action) {
    switch (action.type) {
        case 'input':
            player.setInput(action.input);
            break;
        case 'select':
            player.select(action);
            break;
        case 'release':
            player.releaseInput();
            break;
        case 'visibility':
            player.setVisible(action.visible);
            break;
        case 'party':
            player.setParty(action.attached === true);
            break;
    }
}

export class ChannelWorld {
    #map;
    #seats = new Map();
    #villagers = createVillagers();
    #clock = tickTime(village);
    #tick = 0;

    constructor({ blocks, entrances, bounds }) {
        this.#map = { blocks, entrances, bounds };
    }
    get tick() {
        return this.#tick;
    }
    getConnection(playerId) {
        return this.#seats.get(playerId)?.connection;
    }
    save() {
        return {
            tick: this.#tick,
            villagers: this.#villagers.map((pose) => ({ ...pose })),
            seats: Array.from(this.#seats, ([controlSeat, { player, ...metadata }]) => ({
                controlSeat,
                ...metadata,
                state: player.save(),
            })),
        };
    }
    load({ tick, villagers, seats }) {
        this.#tick = tick;
        this.#villagers = villagers.map((pose) => ({ ...pose }));
        this.#seats = new Map(
            seats.map(({ controlSeat, state, ...metadata }) => [
                controlSeat,
                { ...metadata, player: new VillagePlayer(this.#map, null, state) },
            ]),
        );
    }

    #open(x, y) {
        const { left, top, right, bottom } = this.#map.bounds ?? village.bounds;
        return (
            x >= left &&
            y >= top &&
            x <= right &&
            y <= bottom &&
            !this.#map.blocks.some((rect) => contains(rect, x, y))
        );
    }
    #spawn(occupied) {
        const [cx, cy] = residents[0].start;
        const gap = village.followGapPx;
        const bounds = this.#map.bounds ?? village.bounds;
        const rings = Math.ceil(
            Math.max(bounds.right - bounds.left, bounds.bottom - bounds.top) / gap,
        );
        for (let radius = 0; radius <= rings; radius++) {
            for (let j = -radius; j <= radius; j++)
                for (let i = -radius; i <= radius; i++) {
                    if (Math.max(Math.abs(i), Math.abs(j)) !== radius) continue;
                    const x = cx + i * gap,
                        y = cy + j * gap;
                    if (
                        !this.#open(x, y) ||
                        this.#map.entrances.some(({ door }) => contains(door, x, y))
                    )
                        continue;
                    if (!occupied.some((p) => (p.x - x) ** 2 + (p.y - y) ** 2 < gap * gap * 0.99))
                        return { x, y };
                }
        }
        throw Error('No free village spawn');
    }
    sync(seats) {
        const next = new Map();
        const ordered = [...seats].sort((a, b) => a.index - b.index);
        const occupied = [...this.#villagers];
        const claimed = new Set();
        for (const seat of ordered) {
            const current = this.#seats.get(seat.controlSeat);
            if (current && current.connection === seat.connection) {
                occupied.push(current.player.pose);
                if (!seat.partner && current.player.party !== null)
                    claimed.add(current.player.party);
            } else if (seat.spawn && this.#open(seat.spawn.x, seat.spawn.y))
                occupied.push(seat.spawn);
        }
        for (const {
            controlSeat: id,
            index,
            connection,
            avatar = null,
            partner = null,
            spawn = null,
        } of ordered) {
            const prev = this.#seats.get(id);
            let player = prev?.connection === connection ? prev?.player : null;
            if (!player) {
                const { x, y } =
                    spawn && this.#open(spawn.x, spawn.y) ? spawn : this.#spawn(occupied);
                const valid = (i) => Number.isInteger(i) && i >= 1 && i <= this.#villagers.length;
                const party =
                    !partner && valid(spawn?.party) && !claimed.has(spawn.party)
                        ? spawn.party
                        : null;
                if (party !== null) claimed.add(party);
                player = new VillagePlayer(this.#map, {
                    poses: [{ x, y, cx: x + 26, cy: y - 41, fx: 0, fy: -1 }],
                    party,
                    selected: valid(spawn?.selected) ? spawn.selected : 1,
                });
                occupied.push(player.pose);
            }
            if (partner && player.party !== null) player.clearParty();
            next.set(id, {
                player,
                index,
                connection,
                avatar,
                partner,
                spawn: spawn ? { ...spawn } : null,
            });
        }
        this.#seats = next;
    }

    step(commands) {
        for (const { playerId, action } of commands) {
            const seat = this.#seats.get(playerId);
            if (seat) act(seat.player, action);
        }
        const events = [];
        const players = Array.from(this.#seats.values(), (s) => s.player);
        // Read partner movement from the same pre-step boundary, regardless of seat order.
        const leaders = new Map();
        for (const [id, { player }] of this.#seats)
            if (player.controlling) leaders.set(id, { ...player.pose });
        for (const [playerId, { player, partner }] of this.#seats) {
            const canJoin = (index) =>
                !partner && !players.some((other) => other !== player && other.party === index);
            for (const event of player.advance(this.#clock, leaders.get(partner), canJoin)) {
                events.push({ ...event, playerId });
            }
        }
        advanceVillagers(this.#map, this.#villagers, players, this.#clock, ++this.#tick);
        return events;
    }

    display(you) {
        const self = this.#seats.get(you);
        if (!self) return null;
        const poses = [self.player.pose, ...this.#villagers];
        let member = self.player.party;
        for (const [id, { player }] of this.#seats) {
            if (id === you) continue;
            if (id === self.partner) member = poses.length;
            poses.push(player.pose);
        }
        return { poses, member };
    }
    checkpoint(you) {
        return this.#seats.get(you)?.player.checkpoint(this.#tick, this.#villagers);
    }
}
