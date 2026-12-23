import { configurePwa } from './pwa.js';
import { paintPads } from './presentation/hall.js';
import { createGroupHall } from './network/group-hall.js';
import { hallSpawn } from './simulation/hall.js';
import { hallMap, roomLayout, roomProfile } from './integration/actions.js';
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
import { createRenderer, restoreRendererContext } from './presentation/renderer.js';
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
gamePanel.inert = true;
const debug = new URLSearchParams(location.search).has('debug');
const shutdownTimeoutMs = 4500;
const maxConsecutiveDrawFailures = 5;

// Only the active lifecycle object holds a host and renderer. A checkpoint is
// opaque transit data between Worker instances, not a second world or save.
let current = { phase: 'idle' };
canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    const scene = current;
    // Renderer dispose loses the context on purpose while a game runs;
    // only a live scene losing it needs the fail/retry recovery path.
    if (!scene.renderer || !['village', 'loading'].includes(scene.phase)) return;
    const error = new Error('화면 그래픽이 중단됐어요. 다시 시도해 주세요.');
    error.code = 'context-lost';
    void fail(scene, error);
});
let residentAppearance, session, hall;
function selfSeat() {
    const roster = session?.roster;
    return roster?.seats.find((s) => s.controlSeat === roster.you);
}
function label(id) {
    return seatLabels[Number(id.slice(1))].name;
}
function openSession() {
    const connection = createVillageSession({
        avatar: AVATAR_CATALOG.indexOf(residentAppearance[0].avatar),
        onRoster(packet) {
            current.chains = drawChains(packet);
            current.link?.update(packet);
            if (current.phase === 'village') reflectParty(current.member);
        },
        onSignal(packet) {
            if (!hall.signal(packet)) current.link?.signal(packet);
        },
        onTravel(packet) {
            if (packet.type !== 'game-signal') return hall.receive(packet);
            if (packet.roomId === hall.state?.roomId && activeLaunch?.trip?.key === packet.key)
                slot?.bridge.signal(packet.packet);
        },
        onDisconnect() {
            cancelTravel();
            hall.disconnected();
            current.hallLink?.close();
            current.hallLink = null;
            current.link?.disconnect();
            if (current.phase === 'village') $('party').textContent = '마을에 다시 연결하는 중…';
        },
        onError(error) {
            cancelTravel();
            if (current.link) void fail(current, error);
            else if (current.room) $('party').textContent = '마을 연결 끊김';
        },
    });
    hall = createGroupHall({
        getScene: () => current,
        session: connection,
        base: residentAppearance,
        prepare: prepareInterior,
        enter: (portal, map) => void enterPortal(current, portal, null, map),
        refresh: refreshHall,
        launch: receiveTravel,
        abort: (key) => {
            if (trip?.key === key) cancelTravel();
        },
        notice: reportTravelFailure,
    });
    return connection;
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
    const linked = me?.chain?.length > 1;
    const state = invite
        ? label(invite) + '의 손잡기 요청'
        : inviting
          ? label(inviting.controlSeat) + '에게 손을 내밀었어요'
          : linked
            ? '손잡기 · ' + me.chain.length + '명'
            : member !== null
              ? '파티 2명 · AI 동료'
              : current.room
                ? '혼자'
                : count > 1
                  ? '접속 ' + count + '명'
                  : '혼자 · AI 주민 ' + (residents.length - 1) + '명';
    $('decline').hidden = !invite || !!current.room || current.phase !== 'village';
    $('party').textContent =
        current.travelNotice ?? (current.room && hall?.group ? hallStatus() : state);
    $('action').textContent = invite
        ? '수락'
        : inviting
          ? '취소'
          : linked || member !== null
            ? '손 놓기'
            : '손잡기';
}
function hallStatus() {
    const h = hall.state;
    const status = '준비 ' + h.ready.length + ' / ' + h.members.length;
    if (h.playing.length) return '게임 중 ' + h.playing.length + '명 · 복귀 대기';
    if (hall.seconds !== null) return status + ' · ' + hall.seconds + '초 후 시작';
    return status + (h.ready.includes(h.you) ? ' · 준비 완료' : '');
}
function drawChains(roster) {
    if (!roster) return [];
    return roster.seats
        .filter((s) => s.chain?.length > 1 && s.chain[0] === s.controlSeat)
        .map((s) => s.chain.map((id) => (id === roster.you ? 'player' : id)));
}
function refreshHall(scene) {
    if (!scene.room || scene.phase !== 'village' || !hall.state) return;
    const profile = roomProfile(scene.room.portal, hall.state.members.length);
    if (!scene.panel && scene.room.map.profile !== profile) {
        void changeLayout(scene);
        return;
    }
    hall.sync(scene);
    reflectParty(scene.member);
}
async function changeLayout(scene) {
    setCurrent(Object.assign(scene, { phase: 'leaving' }));
    teardownVillage(scene);
    try {
        const snapshot = await stopAndExport(scene);
        await scene.host.close();
        if (current !== scene) return;
        if (!roomProfile(scene.room.portal, hall.state.members.length)) {
            exitHall(scene.room);
            return;
        }
        await startVillage(snapshot, scene.room);
    } catch (error) {
        await fail(scene, error);
    }
}
function teardownVillage(scene) {
    scene.hallLink?.close();
    scene.hallLink = null;
    clearTimeout(scene.noticeTimer);
    hideEntry();
    cancelAnimationFrame(scene.frame);
    scene.input?.dispose();
    scene.input = null;
    scene.renderer?.dispose();
    scene.renderer = null;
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
    $('journeyActions').hidden = true;
    canvas.removeAttribute('aria-busy');
    if (activeLaunch?.scene === scene) {
        activeLaunch = null;
        gamePanel.hidden = true;
        gamePanel.inert = true;
        document.documentElement.removeAttribute('data-panel');
        $('leaveRoom').disabled = false;
    }
    discardFrame();
    setCurrent({ phase: 'failed', checkpoint: scene.checkpoint, room: scene.room });
    $('hint').textContent =
        error.code && typeof error.code === 'string'
            ? error.message
            : scene.room
              ? '실내를 열지 못했어요. 다시 시도하거나 광장으로 돌아가세요.'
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
        hideEntry();
        current.prepared = null;
    }
    current.host.send({ type: 'visibility', visible: !document.hidden && !current.panel });
});
function onVillageEvent(scene, event) {
    if (current !== scene) return;
    if (event.type === 'hall-local') {
        scene.hallLink?.local(event.pose);
        return;
    }
    if (event.type === 'appearance') {
        const others = event.seats
            .filter((s) => s.controlSeat !== session.roster?.you)
            .sort((a, b) => a.index - b.index);
        scene.people = multiplayerAppearance(residentAppearance, others);
        scene.renderer?.setResidents(scene.people);
        scene.poses = createPoseView(scene.people, event.revision);
        scene.lastInput = null;
        return;
    }
    if (event.epoch !== undefined) {
        scene.link?.handle(event);
        return;
    }
    if (event.type === 'destination') scene.destination = event.point;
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
        if (scene.room && hall?.group && scene.seconds !== hall.seconds) {
            scene.seconds = hall.seconds;
            reflectParty(scene.member);
        }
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
            if (scene.room && selection.residentIndex !== undefined) continue;
            if (!scene.room && selection.residentIndex >= residents.length) {
                const target = scene.people[selection.residentIndex];
                if (target) session.send({ type: 'invite', to: target.id });
            } else scene.host.send({ type: 'select', ...selection });
        }
        scene.host.readFrame((bytes) => scene.poses.receive(bytes, nowMs));
        if (scene.poses.tick >= 0) {
            const view = scene.poses.frame(nowMs);
            const player = view.sample(residents[0].id, 0);
            if (!player) {
                scene.drawFailures = 0;
                return;
            }
            scene.camera.follow(player, nowMs);
            const stats = scene.renderer.draw(view, scene.member, scene.camera.viewport, {
                pointerType,
                chains: scene.room ? undefined : scene.chains,
                group: !!scene.room && hall?.group,
                readyIds: scene.room ? hall?.readyIds : undefined,
                touchRing: scene.touchRing,
                destination: scene.destination,
                nowMs,
            });
            if (stats && !scene.presented) {
                scene.presented = true;
                journey.hidden = true;
                $('journeyActions').hidden = true;
                canvas.removeAttribute('aria-busy');
            }
            if (debug && stats) {
                const gate = scene.portals.find((p) => p.previewUrl);
                const lot = scene.portals.find((p) => !p.previewUrl);
                const audio = scene.sound?.snapshot();
                document.documentElement.dataset.renderStats = JSON.stringify({
                    tick: scene.poses.tick,
                    mesh: scene.link?.debug(),
                    hall:
                        scene.room && hall?.state
                            ? { ...hall.state, openCount: scene.hallLink?.openCount ?? 0 }
                            : null,
                    destination: scene.destination ?? null,
                    room: scene.room?.portal.id ?? null,
                    buildings: scene.room
                        ? []
                        : scene.portals
                              .filter((p) => p.previewUrl)
                              .map((p) => ({
                                  id: p.id,
                                  door: p.door,
                                  screen: scene.camera.project(p.x, p.y, p.signHeight),
                              })),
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
        scene.drawFailures = 0;
    } catch (error) {
        // The next frame is already scheduled: a transient exception retries
        // there instead of ending the scene. Only a persistent failure
        // reaches the fail UI.
        scene.drawFailures = (scene.drawFailures ?? 0) + 1;
        if (scene.drawFailures >= maxConsecutiveDrawFailures) void fail(scene, error);
        else console.error(error);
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
// Loading stages mirror real signals only: 0 game document connecting,
// 1 showcase demo preparing, 2 interior/residents. No invented percentage;
// the current step pulses while its signal is outstanding.
function setJourneyStage(stage, failed = false) {
    journey.dataset.stage = String(stage);
    journey.toggleAttribute('data-failed', failed);
    [...$('journeySteps').children].forEach((step, index) => {
        if (!failed && index === stage) step.setAttribute('aria-current', 'step');
        else step.removeAttribute('aria-current');
    });
}
function showJourney(title, status, returning = false, room = false) {
    journey.hidden = false;
    journey.toggleAttribute('data-returning', returning);
    journey.toggleAttribute('data-room', room);
    setJourneyStage(0);
    $('journeyTitle').textContent = title;
    $('journeyStatus').textContent = status;
    $('journeyActions').hidden = true;
    canvas.setAttribute('aria-busy', 'true');
}
async function startVillage(checkpoint, room = null, { reboot = false } = {}) {
    const scene = { phase: 'loading', room, checkpoint, member: null, frame: 0 };
    setCurrent(scene);
    showJourney(
        room?.portal.name ?? '별빛 광장',
        room ? room.portal.name + ' 불러오는 중…' : '광장을 불러오는 중…',
        !!checkpoint || !!room,
        !!room,
    );
    try {
        if (room) {
            // Building-entry loading gate: the game document and its showcase
            // boot behind the journey screen, and the room is only built once
            // preparation settles, so no load peak lands inside the room.
            const prepared = await prepareSlot(room.portal, reboot);
            if (current !== scene) return;
            if (prepared === 'failed') {
                scene.gateFailure = true;
                $('journeyActions').hidden = false;
                canvas.removeAttribute('aria-busy');
                return;
            }
            setJourneyStage(2);
            $('journeyStatus').textContent = '실내를 불러오는 중…';
        }
        if (room && !room.interior) {
            const pending = room.pending;
            delete room.pending;
            const result = pending ? await pending : { map: await hallMap(room.portal) };
            if (result.error) throw result.error;
            const interior = result.map;
            if (!interior.portals.some((p) => p.surface !== 'exit'))
                throw Error('No usable game actions');
            room.interior = interior;
        }
        if (room) {
            const count = hall?.state?.members.length ?? 1;
            if (!room.map || room.map.profile !== roomProfile(room.portal, count)) {
                room.map = roomLayout(room.portal, room.interior, count);
                paintPads(room.map);
            }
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
                spawn: map.spawn,
                debug,
                checkpoint,
                bounds: map.bounds,
                blocks: map.blocks,
                entrances: map.portals
                    .filter((p) => p.previewUrl)
                    .map(({ id, door }) => ({ id, door, toggle: id === 'ready' })),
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
        await restoreRendererContext(canvas);
        if (current !== scene) {
            await host.close();
            return;
        }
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
            if (hall?.state) refreshHall(scene);
            if (current !== scene || scene.phase !== 'village') return;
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
    const position = hallSpawn(spawn, bounds, hall?.state?.members.indexOf(hall.state.you));
    const poses = checkpoint.poses.map((pose, index) => {
        const x = Math.min(bounds.right, position.x + (index ? village.followGapPx : 0)),
            y = position.y;
        return { ...pose, x, y, cx: x + 24, cy: y - 42, fx: 0, fy: -1 };
    });
    return { ...checkpoint, poses, party: hall?.state ? null : checkpoint.party };
}

// Community owns the relationship and travel request. The game chooses the
// difficulty and reserves seats only after both documents have loaded.
let trip;
function reportTravelFailure(message = '함께 입장하지 못했어요. 다시 시도해 주세요.') {
    if (current.phase !== 'village') return;
    const scene = current;
    scene.travelNotice = message;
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
    const scene = current;
    const pad = scene.room?.portal.actions.find((p) => p.id === message.action && p.party);
    if (
        trip ||
        scene.phase !== 'village' ||
        scene.panel ||
        scene.room?.portal.id !== message.game ||
        !pad ||
        message.size !== hall.state?.members.length ||
        scene.room.map.profile.startAction !== message.action
    ) {
        hall.send('travel-cancel', { key: message.key });
        return;
    }
    trip = {
        key: message.key,
        slot: message.slot,
        size: message.size,
        building: scene.room.portal,
    };
    void enterPortal(scene, pad, trip);
}
function exitHall(room) {
    if (hall?.state) {
        hall.send('hall-leave');
        hall.clear();
    }
    discardFrame();
    return startVillage(room.outside);
}
async function enterPortal(scene, portal, travel = null, interior = null) {
    if (current !== scene || scene.phase !== 'village' || scene.panel) return;
    if (!scene.room && !interior) {
        const size = selfSeat()?.chain?.length;
        if (!size || !roomProfile(portal, size)) {
            hideEntry();
            const max = Array.isArray(portal.rooms)
                ? Math.max(...portal.rooms.map((r) => r?.maxPlayers))
                : 1;
            reportTravelFailure(
                size > max && max > 0
                    ? `${portal.name}은 최대 ${max}명까지 입장할 수 있어요.`
                    : '이 인원으로는 입장할 수 없어요.',
            );
            return;
        }
        if (size > 1) {
            hideEntry();
            if (!session.send({ type: 'hall-enter', game: portal.id })) reportTravelFailure();
            return;
        }
    }
    if (portal.surface === 'ready') {
        hideEntry();
        if (hall.state?.playing.length) reportTravelFailure('모두 돌아오면 준비할 수 있어요.');
        else if (!hall.send('hall-toggle')) reportTravelFailure();
        return;
    }
    if (hall?.state && portal.surface === 'panel' && !hall.send('hall-panel'))
        return reportTravelFailure();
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
    if (!scene.room) showJourney(portal.name, portal.name + ' 불러오는 중…', false, true);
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
                interior,
                pending: interior ? undefined : prepareInterior(scene, portal),
            });
        }
        if (portal.surface === 'exit') {
            return exitHall(scene.room);
        }
        openGame(portal, scene);
    } catch (error) {
        if (travel) {
            hall.send('travel-cancel', { key: travel.key });
            trip = null;
        }
        await fail(scene, error);
    }
}
$('leaveRoom').addEventListener('click', () => {
    if (current.room && current.phase === 'failed') void exitHall(current.room);
    else if (current.room && current.phase === 'village')
        void enterPortal(current, { surface: 'exit' });
});
$('decline').addEventListener('click', () => {
    if (selfSeat()?.invitedBy) session.send({ type: 'cancel-invite' });
    canvas.focus({ preventScroll: true });
});
$('action').addEventListener('click', () => {
    const scene = current;
    if (scene.phase !== 'village' || scene.room || scene.panel) return;
    const me = selfSeat();
    if (me?.invitedBy) session.send({ type: 'invite', to: me.invitedBy });
    else if (session.roster?.seats.some((s) => s.invitedBy === me?.controlSeat))
        session.send({ type: 'cancel-invite' });
    else if (me?.chain.length > 1) session.send({ type: 'leave-party' });
    else scene.host.send({ type: 'party', attached: scene.member === null });
    canvas.focus({ preventScroll: true });
});

let activeLaunch;
let slot;
let gate = null;
// One slot only: the game iframe is created at building entry behind the
// loading gate and discarded when returning to the plaza, so walking the
// plaza never boots a game document.
function layoutClosedPanel() {
    // The showcase demo boots while the panel is closed, so a closed panel
    // is laid out at the opened panel size (style.css keeps that size while
    // hidden) with the panel head already taking its row. Opening a game
    // surface re-lays the panel out full-screen in openGame() before
    // activate(), so both surfaces start at a real size.
    gamePanel.dataset.surface = 'panel';
    $('panelTitle').textContent = slot.portal.name + ' · 쇼케이스';
    $('panelHead').hidden = false;
    gamePanel.inert = true;
}
function discardFrame() {
    if (!slot) return;
    slot.bridge.close();
    slot.frame.remove();
    slot = null;
    delete gamePanel.dataset.bridge;
    delete gamePanel.dataset.surface;
    $('panelHead').hidden = true;
}
function ensureFrame(portal) {
    if (slot?.portal === portal) {
        if (gamePanel.hidden) layoutClosedPanel();
        return slot;
    }
    discardFrame();
    const frame = document.createElement('iframe');
    frame.inert = true;
    frame.loading = 'eager';
    frame.title = portal.name;
    slot = { frame, portal };
    if (gamePanel.hidden) layoutClosedPanel();
    gamePanel.append(frame);
    bootFrame(slot);
    return slot;
}
function gateStatus(state, detail) {
    if (!gate) return;
    const name = gate.portal.name;
    // Bridge states are the stage signals: connecting = game document
    // booting, preparing = showcase demo preparing, standby = both done.
    if (state === 'failed') setJourneyStage(Number(journey.dataset.stage) || 0, true);
    else if (state === 'standby') setJourneyStage(2);
    else if (state === 'connecting') setJourneyStage(0);
    else setJourneyStage(1);
    $('journeyStatus').textContent =
        state === 'failed'
            ? detail || name + ' 불러오기에 실패했어요.'
            : state === 'standby'
              ? '실내를 불러오는 중…'
              : state === 'connecting'
                ? name + ' 불러오는 중…'
                : '시연을 준비하는 중…';
}
// Create or reboot the game document and wait until preparation settles.
// The caller owns the journey screen; this only drives its status line.
async function prepareSlot(portal, reboot = false) {
    gate = { portal };
    try {
        const prepared = ensureFrame(portal);
        if (reboot || gamePanel.dataset.bridge === 'failed') bootFrame(prepared);
        else gateStatus(gamePanel.dataset.bridge);
        prepared.bridge.prepare();
        return await prepared.bridge.whenPrepared();
    } finally {
        if (gate?.portal === portal) gate = null;
    }
}

// A completed raid owns document-scoped graphics, sound and network resources.
// Navigate the same iframe back to its inert entry. Panels stay in-document.
function bootFrame(frameSlot) {
    frameSlot.bridge?.close();
    frameSlot.frame.inert = true;
    frameSlot.bridge = hostCommunityGame({
        frame: frameSlot.frame,
        origin: new URL(frameSlot.portal.previewUrl).origin,
        onState(state, detail) {
            gamePanel.dataset.bridge = state;
            if (gate?.portal === frameSlot.portal) gateStatus(state, detail);
            if (activeLaunch) presentLaunch(activeLaunch, state, detail);
        },
        onSignal(packet, party) {
            if (activeLaunch?.trip?.key === party.key)
                hall.send('game-signal', { key: party.key, packet });
        },
        onReturn() {
            if (activeLaunch) restoreVillage(activeLaunch, true);
        },
    });
    frameSlot.frame.src = communityEntry(frameSlot.portal.previewUrl);
}

function finishPanelReturn(scene) {
    // The panel shifts the canvas with CSS. Removing a transform does not
    // notify ResizeObserver after a phone rotates while the panel is open.
    scene.camera.refreshViewport();
    scene.panel = false;
    if (hall?.state) hall.send('hall-back');
    $('leaveRoom').disabled = false;
    scene.host.send({ type: 'visibility', visible: !document.hidden });
    attachInput(scene);
    canvas.focus({ preventScroll: true });
}
// A panel that did not close cleanly reboots its document; that reboot runs
// behind the journey gate instead of in the room background.
async function gatePanelReturn(scene) {
    cancelAnimationFrame(scene.frame);
    showJourney(scene.room.portal.name, scene.room.portal.name + ' 불러오는 중…', true, true);
    const prepared = await prepareSlot(scene.room.portal, true);
    if (current !== scene || scene.phase !== 'village') return;
    if (prepared === 'failed') {
        scene.gateFailure = true;
        $('journeyActions').hidden = false;
        canvas.removeAttribute('aria-busy');
        return;
    }
    journey.hidden = true;
    canvas.removeAttribute('aria-busy');
    finishPanelReturn(scene);
    scene.frame = requestAnimationFrame((nowMs) => draw(scene, nowMs));
}
function restoreVillage(launch, completed = false) {
    if (activeLaunch !== launch) return;
    const { scene, portal } = launch;
    const aborted = Boolean(launch.trip && !launch.admitted);
    if (aborted && trip === launch.trip) {
        hall.send('travel-cancel', { key: trip.key });
        trip = null;
    }
    if (launch.trip && launch.admitted) hall.send('hall-return');
    activeLaunch = null;
    $('game-retry').onclick = null;
    slot.frame.inert = true;
    delete gamePanel.dataset.action;
    gamePanel.hidden = true;
    document.documentElement.removeAttribute('data-panel');
    // A completed panel keeps its document on standby for instant reopening.
    // Anything else reboots behind the loading gate before the room shows.
    const reboot = !completed || portal.surface === 'game';
    if (!scene.room) discardFrame();
    else layoutClosedPanel();
    if (portal.surface === 'panel') {
        if (reboot) void gatePanelReturn(scene);
        else finishPanelReturn(scene);
    } else
        void startVillage(scene.checkpoint, scene.room, { reboot }).then(() => {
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
    gamePanel.inert = false;
    gamePanel.hidden = false;
    const party = travel ? { key: travel.key, slot: travel.slot, size: travel.size } : undefined;
    if (travel && gamePanel.dataset.bridge === 'failed') return restoreVillage(launch);
    slot.bridge.activate(portal.id, portal.surface, party);
    $('game-retry').onclick = () => {
        if (activeLaunch !== launch || travel) return;
        bootFrame(slot);
        slot.bridge.activate(portal.id, portal.surface);
    };
}

function presentLaunch(launch, state, detail) {
    const { portal } = launch;
    const { frame } = slot;
    const panel = $('game-connection');
    const ready = state === 'ready';
    if (launch.trip && !launch.admitted) {
        if (ready) {
            launch.admitted = true;
            hall.send('travel-ready', { key: launch.trip.key });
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
$('panelClose').onclick = () => slot?.bridge.requestClose();
$('waitMore').onclick = () => slot?.bridge.wait();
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
$('journeyRetry').onclick = () => {
    const scene = current;
    if (!scene.gateFailure || !scene.room) return;
    scene.gateFailure = false;
    $('journeyActions').hidden = true;
    if (scene.phase === 'loading') void startVillage(scene.checkpoint, scene.room);
    else if (scene.phase === 'village' && scene.panel) void gatePanelReturn(scene);
};
$('journeyPlaza').onclick = () => {
    const scene = current;
    if (!scene.gateFailure || !scene.room) return;
    scene.gateFailure = false;
    $('journeyActions').hidden = true;
    if (scene.phase === 'loading') void exitHall(scene.room);
    else if (scene.phase === 'village' && scene.panel) {
        journey.hidden = true;
        canvas.removeAttribute('aria-busy');
        scene.panel = false;
        $('leaveRoom').disabled = false;
        void enterPortal(scene, { surface: 'exit' });
    }
};
configurePwa();
void startVillage();
