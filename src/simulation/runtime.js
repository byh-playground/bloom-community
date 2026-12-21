import { createHallPresence } from './hall.js';
import { createPlaza } from './plaza.js';
import { tickTime } from '../../vendor/deterministic.js';
import { createDeadlineScheduler, createLoop } from '../../vendor/simloop.js';
import { village } from '../config.js';
import { writeFrame } from '../frame.js';
import { VillageWorld } from './world.js';

export function createSimulationRuntime(io, init) {
    if (init.plaza) return createPlaza(io, init);
    const world = new VillageWorld(init);
    const clock = tickTime(village);
    const hall = createHallPresence(init, clock, (event) => io.emit(event));
    const publish = () =>
        world.writeDisplay((tick, poses) => {
            const revision = hall.append(tick, poses);
            io.publish((bytes) => writeFrame(bytes, tick, poses, revision));
        });
    let closed = false;
    const emptyInput = new Uint8Array();

    // This is a local session adapter, not a second tick accumulator.
    const session = {
        inputSize: 0,
        profile: village,
        get closed() {
            return closed;
        },
        resimulating: false,
        pace: 1,
        poll() {},
        releaseInput: () => world.releaseInput(),
        // The reliable lane has already delivered the held sample to the World.
        advance() {
            for (const event of world.advance(clock)) io.emit(event);
            return { status: 'advanced', tick: world.tick };
        },
    };
    const loop = createLoop({
        session,
        getInput: () => emptyInput,
        onAdvance: (result) => {
            if (result.status === 'advanced') publish();
        },
        onError: (error) => {
            scheduler.stop();
            throw error;
        },
    });
    const scheduler = createDeadlineScheduler({
        getDeadlineMs: () => loop.nextDeadlineMs,
        pulse: (nowMs) => loop.pulse(nowMs, { render: false }),
    });
    const commands = {
        'hall-roster': hall.roster,
        'hall-pose': hall.receive,
        input: ({ input }) => world.setInput(input),
        release: () => world.releaseInput(),
        visibility: ({ visible }) => world.setVisible(visible),
        select: (action) => world.select(action),
        party: ({ attached }) => world.setParty(attached === true),
        suspend() {
            scheduler.stop();
            world.releaseInput();
            io.emit({ type: 'suspended', checkpoint: world.checkpoint() });
        },
    };
    io.emit({ type: 'party', member: world.party });
    publish();
    scheduler.start();
    return {
        command(value) {
            if (closed || !scheduler.running || !Object.hasOwn(commands, value?.type)) return;
            commands[value.type](value);
        },
        close() {
            closed = true;
            scheduler.stop();
            world.releaseInput();
        },
    };
}
