import { paintPads } from './presentation/hall.js';
import { hallMap } from './integration/actions.js';
import { createSimulationHost } from '../vendor/simulation-host.js';
import { FramePacer } from '../vendor/simloop.js';
import { loadVillage } from './integration/tiled.js';
import { residents, village } from './config.js';
import { communityEntry, hostCommunityGame } from './integration/bridge.js';
import { FRAME_BYTES } from './frame.js';
import { createInput } from './input.js';
import { createPoseView } from './presentation/poses.js';
import { createVillageCamera } from './presentation/camera.js';
import { createVillageSound } from './presentation/sound.js';
import { createRenderer } from './presentation/renderer.js';
import { createVillageSession } from './network/session.js';
import { createPlazaLink } from './network/plaza-link.js';
import { AVATAR_CATALOG } from './presentation/avatar-catalog.js';
import {
    prepareResidentAppearance,
    multiplayerAppearance,
    seatLabels,
} from './presentation/resident-appearance.js';

const $ = (id) => document.getElementById(id);
const canvas = $('world');
const journey = $('journey');
const uiHint = $('hint').innerHTML;
const entryHint = $('entryHint');
const entryProgress = $('entryProgress');
const gamePanel = $('game');
const debug = new URLSearchParams(location.search).has('debug');
const shutdownTimeoutMs = 4500;

// Only the active lifecycle object holds a host and renderer. A checkpoint is
// opaque transit data between Worker instances, not a second world or save.
let current = { phase: 'idle' };
let residentAppearance, session;
function selfSeat() {
    const roster = session?.roster;
    return roster?.seats.find((s) => s.controlSeat === roster.you);
}
function label(id) {
    return seatLabels[Number(id.slice(1))].name;
}
function openSession() {
    return createVillageSession({
        avatar: AVATAR_CATALOG.indexOf(residentAppearance[0].avatar),
        onRoster(packet) {
            current.link?.update(packet);
            if (current.phase === 'village') reflectParty(current.member);
        },
        onSignal(packet) {
            current.link?.signal(packet);
        },
        onTravel: receiveTravel,
        onDisconnect() {
            cancelTravel();
            current.link?.disconnect();
            if (current.phase === 'village') $('party').textContent = '마을에 다시 연결하는 중…';
        },
        onError(error) {
            cancelTravel();
            if (current.link) void fail(current, error);
            else if (current.room) $('party').textContent = '마을 연결 끊김';
        },
    });
}
function setCurrent(next) {
    current = next;
    document.documentElement.toggleAttribute('data-room', !!current.room);
    document.documentElement.dataset.scene = current.phase;
    if (current.phase !== 'village') delete document.documentElement.dataset.renderStats;
    $('decline').hidden = true;
    $('action').disabled = current.phase !== 'village' || !!current.room;
    $('action').hidden = !!current.room;
    $('leaveRoom').hidden = !current.room || !['village', 'failed'].includes(current.phase);
    $('place').textContent = current.room?.portal.name ?? '별빛 광장';
    $('retry').hidden = current.phase !== 'failed';
}
function reflectParty(member) {
    const me = selfSeat(),
        roster = session?.roster;
    const count = roster?.seats.filter((s) => !s.away).length ?? 0;
    const invite = me?.invitedBy;
    const inviting = roster?.seats.find((s) => s.invitedBy === roster.you);
    const state = me?.partner
        ? '파티 2명 · ' + label(me.partner)
        : invite
          ? label(invite) + '의 손잡기 요청'
          : inviting
            ? label(inviting.controlSeat) + '에게 손을 내밀었어요'
            : member !== null
              ? '파티 2명 · AI 동료'
              : current.room
                ? '혼자'
                : count > 1
                  ? '접속 ' + count + '명'
                  : '혼자 · AI 주민 ' + (residents.length - 1) + '명';
    if (current.room) {
        $('action').hidden = !me?.partner;
        $('action').disabled = !me?.partner || current.phase !== 'village';
    }
    $('decline').hidden = !invite || !!current.room || current.phase !== 'village';
    $('party').textContent = current.travelNotice ?? state;
    $('action').textContent = me?.partner
        ? '손 놓기'
        : invite
          ? '수락'
          : inviting
            ? '취소'
            : member === null
              ? '손잡기'
              : '손 놓기';
}
function teardownVillage(scene) {
    clearTimeout(scene.noticeTimer);
    hideEntry();
    cancelAnimationFrame(scene.frame);
    scene.input?.dispose();
    scene.renderer?.dispose();
    scene.camera?.close();
    void scene.sound?.dispose();
}
async function fail(scene, error) {
    if (current !== scene) return;
    console.error(error);
    if (scene.link) {
        scene.link.close();
        session.close();
        session = null;
    }
    journey.hidden = true;
    canvas.removeAttribute('aria-busy');
    if (activeLaunch?.scene === scene) {
        activeLaunch = null;
        gamePanel.hidden = true;
        document.documentElement.removeAttribute('data-panel');
        $('leaveRoom').disabled = false;
    }
    discardFrame();
    setCurrent({ phase: 'failed', checkpoint: scene.checkpoint, room: scene.room });
    $('hint').textContent = scene.room
        ? '실내를 열지 못했어요. 다시 시도하거나 광장으로 돌아가세요.'
        : error.code && typeof error.code === 'string'
          ? error.message
          : '마을을 열지 못했어요. 다시 시도해 주세요.';
    delete document.documentElement.dataset.simulationMode;
    teardownVillage(scene);
    await scene.host?.close();
}
function hideEntry() {
    entryHint.hidden = true;
    entryProgress.hidden = true;
    entryProgress.value = 0;
}
// Start the room artwork independently of the game's inactive document.
function prepareInterior(scene, portal) {
    if (scene.prepared?.portal !== portal) {
        const result = hallMap(portal).then(
            (map) => ({ map }),
            (error) => ({ error }),
        );
        scene.prepared = { portal, result };
    }
    return scene.prepared.result;
}
function entryEvent(scene, event) {
    if (event.type === 'entry-cancel') {
        scene.prepared = null;
        return hideEntry();
    }
    if (document.hidden) return;
    const portal = scene.portals.find((item) => item.id === event.id && item.previewUrl);
    if (!portal) return;
    if (event.type === 'enter') return void enterPortal(scene, portal);
    if (entryProgress.hidden) {
        if (!scene.room) prepareInterior(scene, portal);
        $('entryText').textContent =
            portal.name + (portal.surface === 'panel' ? ' 여는 중' : ' 입장 중');
        entryProgress.hidden = false;
    }
    entryProgress.value = event.progress;
    if (entryHint.hidden) scene.sound?.play('gate');
    entryHint.hidden = false;
}
document.addEventListener('visibilitychange', () => {
    if (current.phase !== 'village') return;
    if (document.hidden) {
        if (!current.room) discardFrame();
        hideEntry();
        current.prepared = null;
    }
    current.host.send({ type: 'visibility', visible: !document.hidden && !current.panel });
});
function onVillageEvent(scene, event) {
    if (current !== scene) return;
    if (event.type === 'appearance') {
        const others = event.seats
            .filter((s) => s.controlSeat !== session.roster?.you)
            .sort((a, b) => a.index - b.index);
        scene.people = multiplayerAppearance(residentAppearance, others);
        scene.renderer.setResidents(scene.people);
        scene.poses = createPoseView(scene.people, event.revision);
        scene.lastInput = null;
        return;
    }
    if (event.epoch !== undefined) {
        scene.link?.handle(event);
        return;
    }
    if (event.type === 'destination') scene.destination = event.point;
    if (event.type === 'approach' && !scene.room && scene.phase === 'village') {
        const portal = scene.portals.find((item) => item.id === event.id && item.previewUrl);
        if (portal && !document.hidden) ensureFrame(portal);
        else discardFrame();
    }
    if (event.type === 'party') {
        if (scene.phase === 'village' && event.member !== null && event.member !== scene.member)
            scene.sound?.play('join');
        scene.member = event.member;
        reflectParty(scene.member);
    }
    if (scene.phase === 'village' && (event.type === 'enter' || event.type.startsWith('entry-')))
        entryEvent(scene, event);
    if (event.type === 'touch-interaction' && scene.phase === 'village')
        scene.touchRing = { x: event.x, y: event.y, startedAtMs: performance.now() };
    if (event.type === 'suspended' && scene.phase === 'leaving')
        scene.onSuspend?.(event.checkpoint);
}
function draw(scene, nowMs) {
    if (current !== scene || scene.phase !== 'village') return;
    scene.frame = requestAnimationFrame((time) => draw(scene, time));
    if (!scene.pacer.accept(nowMs)) return;
    try {
        const { command, pointerType, selections } = scene.input?.sample() ?? {
            command: { dx: 0, dy: 0 },
            pointerType: 'touch',
            selections: [],
        };
        const previous = scene.lastInput;
        if (
            !previous ||
            command.dx !== previous.dx ||
            command.dy !== previous.dy ||
            command.cx !== previous.cx ||
            command.cy !== previous.cy
        ) {
            scene.host.send({ type: 'input', input: command });
            scene.lastInput = command;
        }
        for (const selection of selections) {
            if (!scene.room && selection.residentIndex >= residents.length) {
                const target = scene.people[selection.residentIndex];
                if (target) session.send({ type: 'invite', to: target.id });
            } else scene.host.send({ type: 'select', ...selection });
        }
        scene.host.readFrame((bytes) => scene.poses.receive(bytes, nowMs));
        if (scene.poses.tick >= 0) {
            const view = scene.poses.frame(nowMs);
            const player = view.sample(residents[0].id, 0);
            if (!player) return;
            scene.camera.follow(player, nowMs);
            const stats = scene.renderer.draw(view, scene.member, scene.camera.viewport, {
                pointerType,
                touchRing: scene.touchRing,
                destination: scene.destination,
                nowMs,
            });
            if (stats && !scene.presented) {
                scene.presented = true;
                journey.hidden = true;
                canvas.removeAttribute('aria-busy');
            }
            if (debug && stats) {
                const gate = scene.portals.find((p) => p.previewUrl);
                const lot = scene.portals.find((p) => !p.previewUrl);
                const audio = scene.sound?.snapshot();
                document.documentElement.dataset.renderStats = JSON.stringify({
                    tick: scene.poses.tick,
                    mesh: scene.link?.debug(),
                    destination: scene.destination ?? null,
                    room: scene.room?.portal.id ?? null,
                    pads: scene.room
                        ? scene.portals.map(({ id, x, y, surface }) => ({
                              id,
                              x,
                              y,
                              surface,
                              screen: scene.camera.project(x, y),
                          }))
                        : [],
                    cameraYaw: scene.camera.yaw,
                    avatars: scene.people.map(({ avatar }) => avatar.id),
                    player,
                    door: gate?.door,
                    portal: gate && scene.camera.project(gate.x, gate.y, gate.signHeight),
                    residents: scene.people.slice(1).map(({ id }) => {
                        const pose = view.sample(id, 0);
                        return {
                            id,
                            pose,
                            ...scene.camera.project(pose.x, pose.y, village.selectionOffsetYPx),
                        };
                    }),
                    elsewhere: lot && scene.camera.project(lot.x, lot.y),
                    teammate:
                        scene.member === null
                            ? null
                            : view.sample(scene.people[scene.member]?.id, 0),
                    audio: audio?.state,
                    feedback: audio?.bySound,
                    ...stats,
                });
            }
        }
    } catch (error) {
        void fail(scene, error);
    }
}
function attachInput(scene) {
    scene.input = createInput(canvas, $('stick'), {
        camera: scene.camera,
        pick: (x, y) => scene.renderer.pick(scene.camera, x, y),
        onRelease() {
            scene.lastInput = null;
            scene.touchRing = null;
            if (scene.phase === 'village') scene.host.send({ type: 'release' });
        },
    });
}
async function startVillage(checkpoint, room = null) {
    const scene = { phase: 'loading', room, checkpoint, member: null, frame: 0 };
    setCurrent(scene);
    canvas.setAttribute('aria-busy', 'true');
    journey.hidden = false;
    journey.toggleAttribute('data-returning', !!checkpoint || !!room);
    $('journeyTitle').textContent = room?.portal.name ?? '별빛 광장';
    $('journeyStatus').textContent = room ? '실내를 불러오는 중…' : '광장을 불러오는 중…';
    try {
        if (room) ensureFrame(room.portal).bridge.prepare();
        if (room && !room.map) {
            const pending = room.pending;
            delete room.pending;
            const result = pending ? await pending : { map: await hallMap(room.portal) };
            if (result.error) throw result.error;
            const interior = result.map;
            if (!interior.portals.some((p) => p.surface !== 'exit'))
                throw Error('No usable game actions');
            paintPads(interior);
            room.map = interior;
        }
        const map = room ? room.map : await loadVillage();
        if (room && !checkpoint) checkpoint = roomSpawn(room.outside, map);
        scene.checkpoint = checkpoint;
        scene.portals = map.portals;
        $('journeyStatus').textContent = '주민과 풍경을 준비하는 중…';
        const host = await createSimulationHost({
            runtimeModuleUrl: new URL('./simulation/runtime.js', import.meta.url),
            frameBytes: FRAME_BYTES,
            mode:
                globalThis.crossOriginIsolated && typeof SharedArrayBuffer === 'function'
                    ? 'shared'
                    : 'transfer',
            init: {
                plaza: !room,
                debug,
                checkpoint,
                bounds: map.bounds,
                blocks: map.blocks,
                entrances: map.portals
                    .filter((p) => p.previewUrl)
                    .map(({ id, door }) => ({ id, door })),
            },
            onEvent: (event) => onVillageEvent(scene, event),
            onError: (error) => {
                scene.cancelSuspend?.(error);
                void fail(scene, error);
            },
        });
        if (current !== scene) {
            await host.close();
            return;
        }
        scene.host = host;
        if (document.hidden) host.send({ type: 'visibility', visible: false });
        scene.camera = createVillageCamera(canvas, map.bounds);
        residentAppearance ??= prepareResidentAppearance(residents);
        scene.people = residentAppearance;
        scene.renderer = createRenderer(canvas, residentAppearance, map);
        scene.sound = createVillageSound();
        scene.poses = createPoseView();
        if (!room) {
            session ??= openSession();
            scene.link = createPlazaLink({
                session,
                worker: host,
                onError: (error) => void fail(scene, error),
            });
            const spawn = checkpoint && {
                x: checkpoint.poses[0].x,
                y: checkpoint.poses[0].y,
                party: checkpoint.party,
                selected: checkpoint.selected,
            };
            await session.join(spawn);
            if (current !== scene) return;
        }
        scene.pacer = new FramePacer({ minHz: 60 });
        attachInput(scene);
        setCurrent(Object.assign(scene, { phase: 'village' }));
        reflectParty(scene.member);
        if (checkpoint) canvas.focus({ preventScroll: true });
        document.documentElement.dataset.simulationMode = host.mode;
        if (room) {
            $('hint').textContent =
                `장판을 누르거나 위에 ${village.entryDelayMs / 1000}초간 서세요`;
        } else $('hint').innerHTML = uiHint;
        scene.frame = requestAnimationFrame((nowMs) => draw(scene, nowMs));
    } catch (error) {
        await fail(scene, error);
    }
}
function stopAndExport(scene) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(
            () => scene.cancelSuspend(new Error('Village suspend timed out')),
            shutdownTimeoutMs,
        );
        const finish = (fn, value) => {
            clearTimeout(timer);
            scene.onSuspend = scene.cancelSuspend = null;
            fn(value);
        };
        scene.onSuspend = (data) => finish(resolve, data);
        scene.cancelSuspend = (error) => finish(reject, error);
        if (!scene.host.send({ type: 'suspend' }))
            scene.cancelSuspend(new Error('Village worker is closed'));
    });
}
// The plaza checkpoint owns the return location. A room checkpoint owns
// the pad lock and position while the game runs. Neither contains game saves.
function roomSpawn(checkpoint, { spawn, bounds }) {
    const poses = checkpoint.poses.map((pose, index) => {
        const x = Math.min(bounds.right, spawn[0] + (index ? village.followGapPx : 0)),
            y = spawn[1];
        return { ...pose, x, y, cx: x + 24, cy: y - 42, fx: 0, fy: -1 };
    });
    return { ...checkpoint, poses };
}

// Community owns the relationship and travel request. The game chooses the
// difficulty and reserves seats only after both documents have loaded.
let trip;
function reportTravelFailure() {
    if (current.phase !== 'village') return;
    const scene = current;
    scene.travelNotice = '함께 입장하지 못했어요. 다시 시도해 주세요.';
    reflectParty(scene.member);
    clearTimeout(scene.noticeTimer);
    scene.noticeTimer = setTimeout(() => {
        if (current !== scene) return;
        scene.travelNotice = null;
        reflectParty(scene.member);
    }, 4000);
}
function cancelTravel() {
    if (!trip) return;
    const interrupted = trip;
    trip = null;
    if (activeLaunch?.trip === interrupted) restoreVillage(activeLaunch);
    else reportTravelFailure();
}
function receiveTravel(message) {
    if (message.type === 'travel-failed') return reportTravelFailure();
    if (message.type === 'travel-cancel') {
        if (trip?.key === message.key) cancelTravel();
        return;
    }
    const scene = current;
    const building = scene.room?.portal ?? scene.portals?.find((p) => p.id === message.game);
    const pad = building?.actions?.find((p) => p.id === message.action && p.party);
    if (trip?.key === message.key) return;
    if (
        trip ||
        !selfSeat()?.partner ||
        scene.phase !== 'village' ||
        scene.panel ||
        building?.id !== message.game ||
        !pad
    ) {
        session.send({ type: 'travel-cancel', key: message.key });
        return;
    }
    trip = { key: message.key, slot: message.slot, building };
    void enterPortal(scene, pad, trip);
}
async function enterPortal(scene, portal, travel = null) {
    if (current !== scene || scene.phase !== 'village' || scene.panel) return;
    if (!travel && portal.party) {
        if (!session?.roster) return reportTravelFailure();
        if (selfSeat()?.partner) {
            hideEntry();
            if (!session.send({ type: 'travel', game: scene.room.portal.id, action: portal.id }))
                reportTravelFailure();
            return;
        }
    }
    if (portal.surface === 'panel') {
        hideEntry();
        scene.input.dispose();
        scene.input = null;
        scene.lastInput = null;
        scene.host.send({ type: 'release' });
        scene.host.send({ type: 'visibility', visible: false });
        openGame(portal, scene);
        return;
    }
    if (!scene.room) ensureFrame(travel?.building ?? portal).bridge.prepare();
    setCurrent(Object.assign(scene, { phase: 'leaving' }));
    teardownVillage(scene);
    try {
        scene.checkpoint = await stopAndExport(scene);
        if (scene.link) {
            scene.link.close();
            scene.link = null;
            session.away();
        }
        await scene.host.close();
        if (current !== scene) return;
        delete document.documentElement.dataset.simulationMode;
        if (travel) {
            if (trip !== travel) {
                discardFrame();
                await startVillage(scene.checkpoint, scene.room);
                reportTravelFailure();
                return;
            }
            return openGame(portal, scene, travel);
        }
        if (!scene.room) {
            return startVillage(null, {
                portal,
                outside: scene.checkpoint,
                pending: prepareInterior(scene, portal),
            });
        }
        if (portal.surface === 'exit') {
            discardFrame();
            return startVillage(scene.room.outside);
        }
        openGame(portal, scene);
    } catch (error) {
        if (travel) {
            session?.send({ type: 'travel-cancel', key: travel.key });
            trip = null;
        }
        await fail(scene, error);
    }
}
$('leaveRoom').addEventListener('click', () => {
    if (current.room && current.phase === 'failed') void startVillage(current.room.outside);
    else if (current.room && current.phase === 'village')
        void enterPortal(current, { surface: 'exit' });
});
$('decline').addEventListener('click', () => {
    if (selfSeat()?.invitedBy) session.send({ type: 'leave-party' });
    canvas.focus({ preventScroll: true });
});
$('action').addEventListener('click', () => {
    const scene = current;
    if (scene.phase !== 'village' || scene.panel) return;
    const me = selfSeat();
    if (me?.partner || session.roster?.seats.some((s) => s.invitedBy === me?.controlSeat))
        session.send({ type: 'leave-party' });
    else if (me?.invitedBy) session.send({ type: 'invite', to: me.invitedBy });
    else scene.host.send({ type: 'party', attached: scene.member === null });
    canvas.focus({ preventScroll: true });
});

let activeLaunch;
let warm;
function discardFrame() {
    if (!warm) return;
    warm.bridge.close();
    warm.frame.remove();
    warm = null;
    delete gamePanel.dataset.bridge;
}

function ensureFrame(portal) {
    if (warm?.portal === portal) return warm;
    discardFrame();
    const frame = document.createElement('iframe');
    frame.inert = true;
    frame.loading = 'eager';
    frame.title = portal.name;
    warm = { frame, portal };
    bootFrame(warm);
    gamePanel.append(frame);
    return warm;
}

// A completed raid owns document-scoped graphics, sound and network resources.
// Navigate the same iframe back to its inert entry. Panels stay in-document.
function bootFrame(slot) {
    slot.bridge?.close();
    slot.frame.inert = true;
    slot.bridge = hostCommunityGame({
        frame: slot.frame,
        origin: new URL(slot.portal.previewUrl).origin,
        onState(state, detail) {
            gamePanel.dataset.bridge = state;
            if (activeLaunch) presentLaunch(activeLaunch, state, detail);
        },
        onReturn() {
            if (activeLaunch) restoreVillage(activeLaunch, true);
        },
    });
    slot.frame.src = communityEntry(slot.portal.previewUrl);
}

function restoreVillage(launch, completed = false) {
    if (activeLaunch !== launch) return;
    const { scene, portal } = launch;
    const aborted = Boolean(launch.trip && !launch.admitted);
    if (aborted && trip === launch.trip) {
        session.send({ type: 'travel-cancel', key: trip.key });
        trip = null;
    }
    activeLaunch = null;
    $('game-retry').onclick = null;
    warm.frame.inert = true;
    delete gamePanel.dataset.action;
    delete gamePanel.dataset.surface;
    gamePanel.hidden = true;
    document.documentElement.removeAttribute('data-panel');
    if (!scene.room) discardFrame();
    else if (!completed || portal.surface === 'game') {
        bootFrame(warm);
        warm.bridge.prepare();
    }
    if (portal.surface === 'panel') {
        // The panel shifts the canvas with CSS. Removing a transform does not
        // notify ResizeObserver after a phone rotates while the panel is open.
        scene.camera.refreshViewport();
        scene.panel = false;
        $('leaveRoom').disabled = false;
        scene.host.send({ type: 'visibility', visible: !document.hidden });
        attachInput(scene);
        canvas.focus({ preventScroll: true });
    } else
        void startVillage(scene.checkpoint, scene.room).then(() => {
            if (aborted) reportTravelFailure();
        });
}

function openGame(portal, scene, travel = null) {
    const building = travel?.building ?? scene.room.portal;
    const { frame } = ensureFrame(building);
    frame.title = building.name + ' · ' + portal.name;
    const launch = { scene, portal, trip: travel };
    activeLaunch = launch;
    const embedded = portal.surface === 'panel';
    if (embedded) {
        scene.panel = true;
        $('leaveRoom').disabled = true;
        const { left, right } = scene.room.map.bounds;
        document.documentElement.dataset.panel = portal.x > (left + right) / 2 ? 'left' : 'right';
    } else setCurrent({ phase: 'game' });
    gamePanel.dataset.surface = portal.surface;
    gamePanel.dataset.action = portal.id;
    $('panelTitle').textContent = frame.title;
    $('panelHead').hidden = !embedded;
    gamePanel.hidden = false;
    const party = travel ? { key: travel.key, slot: travel.slot } : undefined;
    if (travel && gamePanel.dataset.bridge === 'failed') return restoreVillage(launch);
    warm.bridge.activate(portal.id, portal.surface, party);
    $('game-retry').onclick = () => {
        if (activeLaunch !== launch || travel) return;
        bootFrame(warm);
        warm.bridge.activate(portal.id, portal.surface);
    };
}

function presentLaunch(launch, state, detail) {
    const { portal } = launch;
    const { frame } = warm;
    const panel = $('game-connection');
    const ready = state === 'ready';
    if (launch.trip && !launch.admitted) {
        if (ready) {
            launch.admitted = true;
            session.send({ type: 'travel-ready', key: launch.trip.key });
            trip = null;
        } else if (state === 'failed') {
            queueMicrotask(() => restoreVillage(launch));
            return;
        }
    }
    const stalled = state === 'delayed' || state === 'unresponsive';
    const saving = state === 'closing' || state === 'delayed';
    panel.hidden = ready;
    frame.inert = !ready;
    if (ready) frame.focus({ preventScroll: true });
    $('panelClose').disabled = !ready;
    $('waitMore').hidden = !stalled;
    $('game-retry').hidden = state !== 'failed' || launch.closing || !!launch.trip;
    $('back').hidden = state === 'closing';
    $('back').textContent =
        stalled || launch.closing
            ? '강제로 돌아가기'
            : launch.scene.room
              ? '← 실내로'
              : '← 광장으로';
    const status = {
        connecting: portal.name + ' 연결 중…',
        preloaded: portal.name + ' 준비 중…',
        preparing: portal.name + ' 준비 중…',
        standby: portal.name + ' 준비 중…',
        starting: portal.name + ' 준비 중…',
        closing: '변경 사항을 저장하고 있어요…',
        delayed: '아직 저장 완료 응답이 없어요. 강제로 돌아가면 변경 사항이 사라질 수 있어요.',
        checking: '게임 응답을 다시 확인하고 있어요…',
        unresponsive: '게임이 응답하지 않아요. 잠시 기다리거나 실내로 돌아갈 수 있어요.',
        failed: detail || portal.name + ' 연결에 실패했어요.',
    };
    const message = status[state] ?? '';
    if ($('game-status').textContent !== message) $('game-status').textContent = message;
    if (saving) launch.closing = true;
}
$('panelClose').onclick = () => warm?.bridge.requestClose();
$('waitMore').onclick = () => warm?.bridge.wait();
$('back').onclick = () => {
    if (!activeLaunch) return;
    if (
        (activeLaunch.closing || ['unresponsive', 'checking'].includes(gamePanel.dataset.bridge)) &&
        !globalThis.confirm('저장하지 못한 변경 사항이 사라질 수 있어요. 실내로 돌아갈까요?')
    )
        return;
    restoreVillage(activeLaunch);
};
$('retry').onclick = () => {
    if (current.phase === 'failed') void startVillage(current.checkpoint, current.room);
};
void startVillage();
