import { createHallLink } from './hall-link.js';
import { roomLayout, roomProfile } from '../integration/actions.js';
import { multiplayerAppearance } from '../presentation/resident-appearance.js';
import { createPoseView } from '../presentation/poses.js';

// The control socket owns membership; the RTC links only exchange presentation poses.
export function createGroupHall({
    getScene,
    session,
    prepare,
    enter,
    refresh,
    launch,
    abort,
    notice,
    base,
}) {
    let pending,
        state,
        deadline = null,
        resuming = false,
        readyIds = new Set(),
        signals = [];
    function send(type, fields = {}) {
        return session.send({ type, roomId: state?.roomId, ...fields });
    }
    async function load(packet) {
        const scene = getScene();
        const portal = scene.portals?.find((p) => p.id === packet.game);
        const { key, size } = packet;
        if (
            scene.phase !== 'village' ||
            scene.room ||
            !portal?.previewUrl ||
            !roomProfile(portal, size)
        ) {
            send('hall-cancel', { key });
            notice('이 인원으로는 입장할 수 없어요.');
            return;
        }
        const trip = { portal, key };
        pending = trip;
        const result = await prepare(scene, portal);
        if (pending !== trip) return;
        try {
            if (result.error) throw result.error;
            roomLayout(portal, result.map, size);
            trip.map = result.map;
            send('hall-accept', { key, rooms: portal.rooms });
        } catch (error) {
            console.warn('Hall unavailable', error);
            send('hall-cancel', { key });
        }
    }
    function receive(packet) {
        if (packet.type === 'hall-prepare') return void load(packet);
        if (packet.type === 'hall-cancel') {
            if (!packet.key || packet.key === pending?.key) {
                pending = null;
                notice('함께 입장하지 못했어요. 다시 시도해 주세요.');
            }
            return;
        }
        if (packet.type === 'hall-left') {
            if (state?.roomId === packet.roomId) clear();
            return;
        }
        if (packet.type === 'hall' && pending?.map && pending.portal.id === packet.game) {
            const { portal, map } = pending;
            pending = null;
            state = packet;
            deadline = null;
            enter(portal, map);
            return;
        }
        if (!state || state.roomId !== packet.roomId) return;
        if (packet.type === 'travel') return launch(packet);
        if (packet.type === 'travel-cancel') return abort(packet.key);
        if (packet.type !== 'hall') return;
        state = packet;
        deadline = packet.remainingMs === null ? null : performance.now() + packet.remainingMs;
        const scene = getScene();
        readyIds = new Set(state.ready.map((id) => (id === state.you ? 'player' : id)));
        if (resuming) {
            resuming = false;
            // Returning or closing equipment while offline must not strand the rest of the room.
            if (scene.room && !scene.panel) {
                send(state.playing.includes(state.you) ? 'hall-return' : 'hall-back');
            }
        }
        if (scene.room && scene.phase === 'village') refresh(scene);
    }
    function sync(scene) {
        if (!state || state.playing.includes(state.you)) return;
        const group = state.members.length > 1;
        const peers = state.seats
            .filter((s) => s.controlSeat !== state.you)
            .map((s) => ({ ...s, groupIndex: state.members.indexOf(s.controlSeat) }));
        const ids = peers.map((p) => p.controlSeat + '-' + p.connection).join(',');
        if (scene.peerIds !== ids) {
            scene.peerIds = ids;
            scene.revision = (scene.revision ?? 0) + 1;
            scene.people = multiplayerAppearance(base, peers);
            scene.renderer.setResidents(scene.people);
            scene.poses = createPoseView(scene.people, scene.revision);
            scene.host.send({ type: 'hall-roster', peers, revision: scene.revision });
        }
        if (!group) {
            scene.hallLink?.close();
            scene.hallLink = null;
            return;
        }
        scene.hallLink ??= createHallLink({ session, worker: scene.host });
        scene.hallLink.update(state);
        for (const signal of signals) scene.hallLink.signal(signal);
        signals = [];
    }
    function clear() {
        state = null;
        readyIds.clear();
        resuming = false;
        deadline = null;
        pending = null;
        signals = [];
    }
    return {
        receive,
        send,
        sync,
        clear,
        signal(packet) {
            if (!state || packet.roomId !== state.roomId) return false;
            const scene = getScene();
            if (scene.hallLink) scene.hallLink.signal(packet);
            else if (signals.length < 512) signals.push(packet);
            return true;
        },
        disconnected() {
            pending = null;
            deadline = null;
            signals = [];
            resuming = !!state;
            readyIds.clear();
            if (state) state = { ...state, ready: [], remainingMs: null };
        },
        get state() {
            return state;
        },
        get seconds() {
            return deadline === null
                ? null
                : Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
        },
        get group() {
            return (state?.members.length ?? 0) > 1;
        },
        get readyIds() {
            return readyIds;
        },
    };
}
