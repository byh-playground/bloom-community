import { createPartyTravel } from './travel.js';
import { createChannelSeats, createMeshIdentity } from '../vendor/game-server.js';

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

function publicSeat({ controlSeat, index, connection, avatar, partner, invitedBy, away, spawn }) {
    return {
        controlSeat,
        playerId: controlSeat,
        index,
        activeAt: 0,
        connection,
        avatar,
        partner,
        invitedBy,
        away,
        spawn,
    };
}

// All membership transitions are synchronous. The coordinator never runs the village simulation.
class VillageChannel {
    roomId = globalThis.crypto.randomUUID();
    members = new Map();
    #seats;
    #travel = createPartyTravel(send);
    #host = null;
    #epoch = 0;
    #connection = 0;
    #identity;
    #retire;
    #now = 0;

    constructor(retire) {
        this.#retire = retire;
        this.#seats = createChannelSeats({ capacity, reconnectMs, now: () => this.#now });
        this.#identity = createMeshIdentity({
            roomId: this.roomId,
            authority: () =>
                this.#host && {
                    socket: this.#host.socket,
                    roomId: this.roomId,
                    epoch: this.#epoch,
                },
            authSeat: (socket) =>
                socket && this.#list().find((member) => member.socket === socket)?.controlSeat,
            socketForSeat: (seat) => this.members.get(seat)?.socket,
            send,
        });
    }

    #list() {
        return Array.from(this.members.values());
    }

    #broadcast(changed) {
        const seats = this.#list()
            .filter((member) => member.socket)
            .sort((a, b) => a.index - b.index);
        const host = present(this.#host) ? this.#host : (seats.find(present) ?? null);
        const takeover = host !== this.#host;
        if (takeover) {
            this.#host = host;
            if (host) this.#epoch++;
        }
        const roster = {
            type: 'roster',
            roomId: this.roomId,
            epoch: this.#epoch,
            host: host?.controlSeat ?? null,
            seats: seats.map(publicSeat),
        };
        if (host) {
            for (const member of seats) {
                if (!present(member) || (!takeover && member !== changed)) continue;
                const ok = this.#identity.bind(host.socket, {
                    roomId: this.roomId,
                    epoch: this.#epoch,
                    binding: publicSeat(member),
                });
                if (!ok) throw new Error('Mesh seat and authenticated socket disagree');
            }
        }
        for (const member of seats) send(member.socket, { ...roster, you: member.controlSeat });
    }

    #clearInvites(member) {
        member.invitedBy = null;
        for (const peer of this.members.values()) {
            if (peer.invitedBy === member.controlSeat) peer.invitedBy = null;
        }
    }

    #leaveParty(member) {
        this.#travel.abort(member);
        this.#clearInvites(member);
        const partner = this.members.get(member.partner);
        if (partner) partner.partner = null;
        member.partner = null;
    }

    #release(member) {
        this.#leaveParty(member);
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
            partner: null,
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
        member.spawn = spawnPoint(spawn);
        send(socket, { type: 'welcome', ticket: member.ticket });
        this.#broadcast(member);
        return null;
    }

    disconnect(member, hold) {
        this.#now = Date.now();
        this.#identity.unbind(member.socket, member.connection);
        this.#seats.disconnect(member.ticket, member.generation, { hold });
        this.#clearInvites(member);
        member.socket = null;
        this.#travel.abort(member);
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
        if (message.type === 'travel') {
            this.#travel.start(member, this.members.get(member.partner), message);
            return;
        }
        if (message.type === 'travel-ready' || message.type === 'travel-cancel') {
            this.#travel.respond(member, message);
            return;
        }
        if (message.type === 'mesh-signal') {
            if (present(member) && present(this.members.get(message.to)))
                this.#identity.signal(member.socket, message);
            return;
        }
        if (message.type === 'away' && typeof message.away === 'boolean') {
            if (member.away === message.away) return;
            if (message.away) {
                this.#identity.unbind(member.socket, member.connection);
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
                member === target ||
                member.partner ||
                target.partner
            )
                return;
            if (member.invitedBy === target.controlSeat) {
                this.#clearInvites(member);
                this.#clearInvites(target);
                member.partner = target.controlSeat;
                target.partner = member.controlSeat;
            } else {
                if (target.invitedBy) return;
                this.#clearInvites(member);
                target.invitedBy = member.controlSeat;
            }
        } else if (message.type === 'leave-party') {
            this.#leaveParty(member);
        } else return;
        this.#broadcast(member.away || message.type !== 'away' ? null : member);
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
