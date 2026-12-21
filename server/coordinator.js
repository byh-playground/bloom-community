import { createHallEntry } from './travel.js';
import { createRoomMesh } from './mesh.js';
import { createHall } from './hall.js';
import { createChannelSeats, createPartyChains } from '../vendor/game-server.js';

import { CHANNEL_CAPACITY as capacity, CHANNEL_PROTOCOL } from '../src/channel.js';
const reconnectMs = 30_000;
const maxPacketLength = 70_000;

function send(socket, message) {
    if (socket.readyState !== 1) return false;
    socket.send(JSON.stringify(message));
    return true;
}

function present(member) {
    return member?.socket && !member.away;
}

function spawnPoint(spawn) {
    if (!spawn) return;
    const { x, y, party = null, selected = null } = spawn;
    if (!Number.isFinite(x) || x < 0 || x > 960 || !Number.isFinite(y) || y < 0 || y > 552) return;
    if (
        ![party, selected].every(
            (slot) => slot === null || (Number.isInteger(slot) && slot >= 1 && slot <= 3),
        )
    )
        return;
    return { x, y, party, selected };
}

function publicSeat(
    { controlSeat, index, connection, avatar, invitedBy, away, spawn },
    chain = [controlSeat],
) {
    return {
        controlSeat,
        playerId: controlSeat,
        index,
        activeAt: 0,
        connection,
        avatar,
        chain,
        invitedBy,
        away,
        spawn,
    };
}

// All membership transitions are synchronous. The coordinator never runs the village simulation.
class VillageChannel {
    #mesh = createRoomMesh(send);
    members = new Map();
    #seats;
    #chains = createPartyChains({ capacity });
    #entry = createHallEntry(send, (trip) => this.#admitHall(trip));
    #connection = 0;
    #retire;
    #now = 0;

    constructor(retire) {
        this.#retire = retire;
        this.#seats = createChannelSeats({ capacity, reconnectMs, now: () => this.#now });
    }

    #broadcast() {
        const entries = [...this.members.values()]
            .filter((m) => m.socket)
            .sort((a, b) => a.index - b.index)
            .map((m) => ({
                socket: m.socket,
                seat: publicSeat(m, this.#chains.members(m.controlSeat)),
            }));
        const roster = { type: 'roster', ...this.#mesh.update(entries) };
        for (const { socket, seat } of entries) send(socket, { ...roster, you: seat.controlSeat });
    }

    #admitHall(trip) {
        const nextConnection = () => ++this.#connection;
        const hall = createHall(trip, send, publicSeat, nextConnection);
        this.#chains.dissolve(trip.seats[0].controlSeat);
        for (const member of trip.seats) {
            this.#clearInvites(member);
            member.hall = hall;
            member.away = true;
            member.spawn = undefined;
            member.connection = nextConnection();
        }
        this.#broadcast();
        hall.broadcast();
    }

    #clearInvites(member) {
        member.invitedBy = null;
        for (const peer of this.members.values()) {
            if (peer.invitedBy === member.controlSeat) peer.invitedBy = null;
        }
    }

    #leaveParty(member) {
        this.#entry.abort(member);
        this.#clearInvites(member);
        this.#chains.leave(member.controlSeat);
    }

    #release(member) {
        this.#leaveParty(member);
        member.hall?.leave(member);
        this.members.delete(member.controlSeat);
        this.#retire(member);
    }

    expire() {
        this.#now = Date.now();
        for (const member of this.members.values()) {
            if (!member.socket && member.expiresAt <= this.#now) {
                globalThis.clearTimeout(member.timer);
                this.#release(member);
                this.#broadcast();
            }
        }
    }

    reserve(avatar) {
        const reservation = this.#seats.reserve();
        if (!reservation) return null;
        let index = 0;
        while (this.members.has('p' + index)) index++;
        const controlSeat = 'p' + index;
        const member = {
            controlSeat,
            index,
            avatar,
            hall: null,
            invitedBy: null,
            ticket: reservation.ticket,
        };
        this.members.set(controlSeat, member);
        return member;
    }

    join(socket, member, { ticket, away, spawn }) {
        const seat = ticket ? this.#seats.tryResume(ticket) : this.#seats.claim(member.ticket);
        if (!seat?.connection) return seat?.status ?? 'invalid-session';
        globalThis.clearTimeout(member.timer);
        member.socket = socket;
        member.generation = seat.connection;
        member.connection = ++this.#connection;
        member.away = away;
        if (!away) member.hall?.leave(member, false);
        member.spawn = spawnPoint(spawn);
        send(socket, { type: 'welcome', ticket: member.ticket });
        this.#broadcast();
        member.hall?.broadcast();
        return null;
    }

    disconnect(member, hold) {
        this.#now = Date.now();
        this.#seats.disconnect(member.ticket, member.generation, { hold });
        this.#clearInvites(member);
        member.socket = null;
        this.#entry.abort(member);
        if (hold) member.hall?.disconnect(member);
        if (hold) {
            member.expiresAt = this.#now + reconnectMs;
            member.timer = globalThis.setTimeout(() => this.expire(), reconnectMs);
            member.timer.unref?.();
        } else {
            this.#release(member);
        }
        this.#broadcast();
    }

    receive(member, message) {
        if (member.hall) return member.hall.receive(member, message);
        const id = member.controlSeat;
        if (message.type === 'hall-enter') {
            const seats = this.#chains.members(id).map((key) => this.members.get(key));
            return this.#entry.start(member, seats, message.game);
        }
        if (message.type === 'hall-accept' || message.type === 'hall-cancel')
            return this.#entry.respond(member, message);
        if (message.type === 'mesh-signal') return this.#mesh.signal(member.socket, message);
        if (message.type === 'away' && typeof message.away === 'boolean') {
            if (member.away === message.away) return;
            if (message.away) {
                if (this.#chains.members(id).length > 1) return;
                this.#clearInvites(member);
            } else {
                member.connection = ++this.#connection;
            }
            member.away = message.away;
            member.spawn = spawnPoint(message.spawn);
        } else if (message.type === 'invite') {
            const target = this.members.get(message.to);
            if (
                !present(member) ||
                !present(target) ||
                this.#entry.has(member) ||
                this.#entry.has(target) ||
                !this.#chains.canConnect(id, target.controlSeat)
            )
                return;
            if (member.invitedBy === target.controlSeat) {
                this.#clearInvites(member);
                this.#clearInvites(target);
                this.#chains.connect(target.controlSeat, id);
            } else {
                if (target.invitedBy) return;
                this.#clearInvites(member);
                target.invitedBy = id;
            }
        } else if (message.type === 'cancel-invite') {
            this.#clearInvites(member);
        } else if (message.type === 'leave-party') {
            this.#leaveParty(member);
        } else return;
        this.#broadcast();
    }
}

export function createVillageCoordinator() {
    const rooms = new Set();
    const tickets = new Map();
    function makeRoom() {
        const room = new VillageChannel((member) => {
            tickets.delete(member.ticket);
            if (!room.members.size) rooms.delete(room);
        });
        room.expire();
        rooms.add(room);
        return room;
    }

    function admit(socket, message) {
        if (message.protocol !== CHANNEL_PROTOCOL) return 'version-mismatch';
        const { avatar, away, ticket } = message;
        if (!Number.isInteger(avatar) || avatar < 0 || avatar >= 192 || typeof away !== 'boolean')
            return 'invalid-join';
        let entry;
        if (ticket != null) {
            entry = tickets.get(ticket);
            if (!entry) return 'invalid-session';
            entry.room.expire();
            if (!tickets.has(ticket)) return 'invalid-session';
        } else {
            for (const room of rooms) {
                room.expire();
                if (room.members.size < capacity && rooms.has(room)) {
                    entry = { room, member: room.reserve(avatar) };
                    break;
                }
            }
            if (!entry) {
                const room = makeRoom();
                entry = { room, member: room.reserve(avatar) };
            }
            tickets.set(entry.member.ticket, entry);
        }
        const error = entry.room.join(socket, entry.member, message);
        return error ?? entry;
    }

    return function connect(socket) {
        let entry;
        let closed = false;
        const timeout = globalThis.setTimeout(() => reject('invalid-join'), 10_000);
        timeout.unref?.();

        function detach(hold) {
            if (closed) return;
            closed = true;
            globalThis.clearTimeout(timeout);
            if (entry) entry.room.disconnect(entry.member, hold);
        }
        function reject(code) {
            if (closed) return;
            send(socket, { type: 'error', code });
            detach(true);
            socket.close(code === 'version-mismatch' ? 4409 : 4001, code);
        }
        socket.addEventListener('close', () => detach(true));
        socket.addEventListener('error', () => detach(true));
        socket.addEventListener('message', ({ data }) => {
            if (closed) return;
            if (typeof data !== 'string' || data.length > maxPacketLength)
                return reject('invalid-message');
            let message;
            try {
                message = JSON.parse(data);
            } catch {
                return reject('invalid-message');
            }
            if (!message || typeof message.type !== 'string') return reject('invalid-message');
            if (!entry) {
                if (message.type !== 'join') return reject('invalid-join');
                const result = admit(socket, message);
                if (typeof result === 'string') return reject(result);
                entry = result;
                globalThis.clearTimeout(timeout);
            } else if (message.type === 'leave') {
                detach(false);
                socket.close(1000, 'leave');
            } else entry.room.receive(entry.member, message);
        });
    };
}
