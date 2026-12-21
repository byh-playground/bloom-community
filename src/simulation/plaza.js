import { createDeadlineScheduler } from '../../vendor/simloop.js';
import { tickTime } from '../../vendor/deterministic.js';
import { village, residents } from '../config.js';
import { writeFrame } from '../frame.js';
import { createRollback } from './rollback.js';

// Authority stays in this Worker. RTC and the control socket remain in the shell.
export function createPlaza(io, init) {
    const cursors = new Map();
    let previous;
    function updateInput(packet) {
        const { dx, dy, cx, cy } = packet.input;
        if (Number.isFinite(cx) && Number.isFinite(cy)) {
            cursors.set(you, { cx, cy });
            emit({ type: 'cursor', cx, cy });
        }
        if (previous?.dx !== dx || previous.dy !== dy) {
            world.submit({ type: 'input', input: { dx, dy } });
            previous = { dx, dy };
        }
    }
    let world,
        host = false,
        epoch,
        you,
        pendingSeats,
        seats = [],
        revision = 0,
        sequence = 0,
        member,
        input,
        held,
        paused = true,
        visible = true;
    let closed = false;
    const clock = tickTime(village);
    const emit = (event) => io.emit({ ...event, epoch });
    function start(packet, checkpoint) {
        world?.close();
        paused = false;
        input = held;
        previous = null;
        cursors.clear();
        ({ host, epoch, you } = packet);
        member = undefined;
        seats = [];
        pendingSeats = null;
        world = createRollback({
            init,
            epoch,
            you,
            host,
            checkpoint,
            onEvent: (event) => {
                if (event.type !== 'party') io.emit(event);
            },
            onSend: (value) => emit({ type: 'publish', value }),
            onSeal: ({ group, canonical }) => emit({ type: 'seal', group, canonical }),
        });
    }
    function pulse(now) {
        if (!world || paused) return;
        if (host && pendingSeats) {
            emit({ type: 'sync', tick: world.tick, seats: pendingSeats });
            world.sync(world.tick, pendingSeats);
            seats = pendingSeats;
            pendingSeats = null;
        }
        if (input && world.display()) {
            updateInput(input);
            input = null;
        }
        if (host) world.seal();
        else world.advance(now);
        const frame = world.display();
        if (!frame || frame.poses.length !== seats.length + residents.length - 1) return;
        if (member !== frame.member) {
            member = frame.member;
            io.emit({ type: 'party', member });
        }
        // Cursor samples never change a world snapshot or trigger rollback.
        let remote = residents.length;
        for (const seat of seats) {
            const index = seat.controlSeat === you ? 0 : remote++;
            const cursor = cursors.get(seat.controlSeat);
            if (cursor) frame.poses[index] = { ...frame.poses[index], ...cursor };
        }
        io.publish((bytes) => writeFrame(bytes, ++sequence, frame.poses, revision));
        if (init.debug) emit({ type: 'progress', tick: world.confirmedTick });
    }
    const scheduler = createDeadlineScheduler({ getIntervalMs: () => clock.stepMs, pulse });
    scheduler.start();
    function setSeats(next) {
        for (const old of seats)
            if (
                !next.some(
                    (s) => s.controlSeat === old.controlSeat && s.connection === old.connection,
                )
            )
                cursors.delete(old.controlSeat);
        seats = next;
        emit({ type: 'appearance', seats, revision: ++revision });
    }
    return {
        command(packet) {
            if (closed) return;
            switch (packet.type) {
                case 'owner': {
                    const saved = world?.snapshot();
                    start(packet, saved);
                    pendingSeats = packet.seats;
                    setSeats(pendingSeats);
                    break;
                }
                case 'join':
                    start(packet, packet.checkpoint);
                    setSeats(packet.seats);
                    break;
                case 'pause':
                    paused = true;
                    host = false;
                    break;
                case 'roster':
                    if (host) {
                        pendingSeats = packet.seats;
                        setSeats(pendingSeats);
                    }
                    break;
                case 'bootstrap':
                    if (host)
                        emit({
                            type: 'initial',
                            id: packet.id,
                            connection: packet.connection,
                            checkpoint: world.snapshot(),
                            seats,
                        });
                    break;
                case 'sync':
                    world.sync(packet.tick, packet.seats);
                    setSeats(packet.seats);
                    break;
                case 'accept':
                    if (host) world.accept(packet.id, packet.value);
                    break;
                case 'direct':
                    if (!host) world?.direct(packet.row);
                    break;
                case 'canonical':
                    if (!host) world?.canonical(packet.bytes);
                    break;
                case 'suspend':
                    scheduler.stop();
                    io.emit({ type: 'suspended', checkpoint: world.checkpoint() });
                    break;
                case 'cursor':
                    if (
                        seats.some(
                            (s) =>
                                s.controlSeat === packet.id && s.connection === packet.connection,
                        )
                    )
                        cursors.set(packet.id, { cx: packet.cx, cy: packet.cy });
                    break;
                case 'input':
                    held = input = packet;
                    break;
                case 'visibility':
                    visible = packet.visible;
                    if (!visible) held = input = previous = null;
                    if (!paused) world?.submit(packet);
                    break;
                case 'release':
                    held = input = previous = null;
                    if (!paused) world?.submit(packet);
                    break;
                case 'select':
                case 'party':
                    if (visible && !paused) world?.submit(packet);
                    break;
            }
        },
        close() {
            closed = true;
            scheduler.stop();
            world?.close();
        },
    };
}
