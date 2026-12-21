import { MultiplayerController, createRegionCommandInbox } from '../../vendor/multiplayer.js';
import { CHANNEL_CAPACITY } from '../channel.js';
import { village } from '../config.js';
import { ChannelWorld } from './channel-world.js';
import { decodeCommand, encodeCommand, payloadBytes, validCommand } from './commands.js';

const players = Array.from({ length: CHANNEL_CAPACITY }, (_, i) => 'p' + i);
const sequenceStride = 1_000_000_000;
const connectionOf = (sequence) => Math.floor(sequence / sequenceStride);
const encoder = new TextEncoder();
const decoder = new TextDecoder();

// GameKit sorts region IDs lexically. Mesh slots are numeric even past p9.
function numericInbox(replica) {
    return createRegionCommandInbox({
        replica: {
            limits: replica.limits,
            group: replica.group,
            get sealedThrough() {
                return replica.sealedThrough;
            },
            get tick() {
                return replica.tick;
            },
            playerIdAt: (index) => players[index],
            receive: (id, packet) => replica.receive(id, packet),
        },
    });
}

export function createRollback({ init, epoch, you, host, checkpoint, onEvent, onSend, onSeal }) {
    const world = new ChannelWorld(init);
    if (checkpoint) {
        world.load(checkpoint.state);
        if (world.tick !== checkpoint.tick) throw Error('Village checkpoint boundary mismatch');
    }
    const group = { id: 'village', epoch, hostId: 'authority', hostKind: 'server', players };
    const online = new MultiplayerController({
        protocol: 'village-mesh',
        topology: 'star-command',
        tickRate: village.tickRate,
        inputLimits: {
            reservationWindowTicks: 10,
            maxPayloadBytes: payloadBytes,
            maxPlayers: CHANNEL_CAPACITY,
        },
        rollback: {
            windowTicks: 8,
            reservationLeadTicks: host ? 0 : 2,
            primeHeadroomTicks: host ? 0 : 2,
            confirmedSnapshotIntervalTicks: 1,
        },
    });
    const authority = host ? online.createHost({ group, tick: world.tick }) : null;
    const roster = new Map();
    const events = new Map();
    const journal = new Map();
    function step(model, tick, commands) {
        if (roster.has(tick)) model.sync(roster.get(tick));
        const actions = [];
        for (const { playerId, payload, sequence } of commands) {
            if (model.getConnection(playerId) === connectionOf(sequence)) {
                actions.push({ playerId, action: decodeCommand(payload, init.entrances) });
            }
        }

        return model.step(actions);
    }
    let seats = checkpoint?.state.seats ?? [];
    let closed = false;
    let counter = 0;

    const replica = online.createRollbackReplica({
        group,
        tick: world.tick,
        localPlayerId: you,
        adapter: {
            saveGraph: () => world.save(),
            loadGraph: (state) => world.load(state),
            exportConfirmed: (state) => encoder.encode(JSON.stringify(state)),
            step({ tick, commands }) {
                events.set(
                    tick,
                    step(world, tick, commands).filter((e) => e.playerId === you),
                );
            },
        },
        onConfirmed({ tick, commands }) {
            journal.set(tick, commands);
            for (const event of events.get(tick) ?? []) onEvent(event);
            events.delete(tick);
        },
    });
    const inbox = numericInbox(replica.replica);
    function accept(id, { tick, sequence, payload }) {
        if (
            closed ||
            !authority ||
            !validCommand(payload) ||
            !Number.isSafeInteger(sequence) ||
            sequence < 0 ||
            !Number.isSafeInteger(tick) ||
            tick < 0 ||
            seats.find((s) => s.controlSeat === id)?.connection !== connectionOf(sequence)
        )
            return false;
        // A late release must still clear held movement. Confirm it at the next
        // open boundary. Peers missing these bytes request that tick's repair.
        return (
            authority.reserve(id, sequence, payload, Math.max(tick, authority.nextTick)) ===
            'accepted'
        );
    }
    function send(action) {
        const seat = seats.find((s) => s.controlSeat === you);
        const bytes = encodeCommand(action, init.entrances);
        if (!seat || !bytes) return false;
        return replica.submitLocal(
            seat.connection * sequenceStride + ++counter,
            bytes,
            (sequence, payload, tick) => {
                const input = { tick, sequence, payload };
                if (authority && !accept(you, input)) return false;
                onSend(input);
                return true;
            },
        );
    }
    function advance(nowMs) {
        if (closed) return;
        online.advanceFrame({ now: nowMs, replica });
        for (const tick of journal.keys())
            if (tick < replica.rollbackBaseTick) journal.delete(tick);
        for (const tick of roster.keys()) if (tick < replica.rollbackBaseTick) roster.delete(tick);
    }
    function snapshot() {
        const { tick, bytes } = replica.saveConfirmed();

        const state = JSON.parse(decoder.decode(bytes));
        if (tick === replica.confirmedBoundary && !roster.has(tick)) return { tick, state };
        const pending = new ChannelWorld(init);
        pending.load(state);
        // A correction can leave the confirmed anchor behind the applied boundary.
        // Replay its short journal on a separate world without resetting live prediction.
        while (pending.tick < replica.confirmedBoundary)
            step(pending, pending.tick, journal.get(pending.tick));
        if (roster.has(pending.tick)) pending.sync(roster.get(pending.tick));
        return { tick: pending.tick, state: pending.save() };
    }
    return {
        get tick() {
            return authority?.nextTick ?? replica.replica.sealedThrough;
        },
        get confirmedTick() {
            return replica.confirmedBoundary;
        },
        advance,
        submit: send,
        accept,
        snapshot,
        direct({ playerIndex, tick, sequence, payload }) {
            const playerId = players[playerIndex];
            if (closed || !playerId || playerId === you || !validCommand(payload)) return false;
            return replica.receiveAcceptedCommand({ playerId, tick, sequence, payload });
        },
        canonical(bytes) {
            return !closed && inbox.receive(bytes);
        },
        sync(tick, next) {
            if (closed) return;
            replica.invalidateFrom(tick);
            roster.set(tick, next);
            seats = next;
        },
        seal() {
            if (closed || !authority) return;
            const canonical = authority.seal(authority.nextTick + 1);
            replica.replica.receive(group.hostId, canonical);
            advance(performance.now());
            onSeal({ group, canonical });
        },
        display() {
            const view = world.display(you);
            return view && { tick: world.tick, ...view };
        },
        checkpoint: () => world.checkpoint(you),
        close() {
            closed = true;
            roster.clear();
            events.clear();
            journal.clear();
        },
    };
}
