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
import { prepareResidentAppearance } from './presentation/resident-appearance.js';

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
let residentAppearance;
function setCurrent(next) {
    current = next;
    document.documentElement.toggleAttribute('data-room', !!current.room);
    document.documentElement.dataset.scene = current.phase;
    if (current.phase !== 'village') delete document.documentElement.dataset.renderStats;
    $('action').disabled = current.phase !== 'village' || !!current.room;
    $('action').hidden = !!current.room;
    $('leaveRoom').hidden = !current.room || !['village', 'failed'].includes(current.phase);
    $('place').textContent = current.room?.portal.name ?? '별빛 광장';
    $('retry').hidden = current.phase !== 'failed';
}
function reflectParty(member) {
    if (current.room) {
        $('party').textContent = member === null ? '혼자' : '파티 2명 · AI 동료';
        return;
    }
    const count = residents.length - 1;
    $('party').textContent = member === null ? `혼자 · AI 주민 ${count}명` : '파티 2명 · AI 동료';
    $('action').textContent = member === null ? '손잡기' : '손 놓기';
}
function teardownVillage(scene) {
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
    journey.hidden = true;
    canvas.removeAttribute('aria-busy');
    if (activeLaunch?.scene === scene) {
        removeLaunch(activeLaunch);
        gamePanel.hidden = true;
        document.documentElement.removeAttribute('data-panel');
        $('leaveRoom').disabled = false;
    }
    setCurrent({ phase: 'failed', checkpoint: scene.checkpoint, room: scene.room });
    $('hint').textContent = scene.room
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
// Keep at most one pending interior per plaza. Prefetch only data and art
// during a user's dwell. The game iframe never starts on a cancelled visit.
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
        for (const selection of selections) scene.host.send({ type: 'select', ...selection });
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
                    avatars: residentAppearance.map(({ avatar }) => avatar.id),
                    player,
                    door: gate?.door,
                    portal: gate && scene.camera.project(gate.x, gate.y, gate.signHeight),
                    residents: residents.slice(1).map(({ id }) => {
                        const pose = view.sample(id, 0);
                        return scene.camera.project(pose.x, pose.y, village.selectionOffsetYPx);
                    }),
                    elsewhere: lot && scene.camera.project(lot.x, lot.y),
                    teammate:
                        scene.member === null ? null : view.sample(residents[scene.member].id, 0),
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
        scene.renderer = createRenderer(canvas, residentAppearance, map);
        scene.sound = createVillageSound();
        scene.poses = createPoseView();
        scene.pacer = new FramePacer({ minHz: 60 });
        attachInput(scene);
        setCurrent(Object.assign(scene, { phase: 'village' }));
        if (checkpoint) canvas.focus({ preventScroll: true });
        document.documentElement.dataset.simulationMode = host.mode;
        if (room) {
            reflectParty(scene.member);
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

async function enterPortal(scene, portal) {
    if (current !== scene || scene.phase !== 'village' || scene.panel) return;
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
    setCurrent(Object.assign(scene, { phase: 'leaving' }));
    teardownVillage(scene);
    try {
        scene.checkpoint = await stopAndExport(scene);
        await scene.host.close();
        if (current !== scene) return;
        delete document.documentElement.dataset.simulationMode;
        if (!scene.room) {
            return startVillage(null, {
                portal,
                outside: scene.checkpoint,
                pending: prepareInterior(scene, portal),
            });
        }
        if (portal.surface === 'exit') {
            return startVillage(scene.room.outside);
        }
        openGame(portal, scene);
    } catch (error) {
        await fail(scene, error);
    }
}
$('leaveRoom').addEventListener('click', () => {
    if (current.room && current.phase === 'failed') void startVillage(current.room.outside);
    else if (current.room && current.phase === 'village')
        void enterPortal(current, { surface: 'exit' });
});
$('action').addEventListener('click', () => {
    const scene = current;
    if (scene.phase !== 'village' || scene.room) return;
    scene.host.send({ type: 'party', attached: scene.member === null });
    canvas.focus({ preventScroll: true });
});

let activeLaunch;
function removeLaunch(launch) {
    launch.bridge.close();
    launch.frame.remove();
    $('game-retry').onclick = null;
    activeLaunch = null;
}
function restoreVillage(launch) {
    if (activeLaunch !== launch) return;
    const { scene, portal } = launch;
    removeLaunch(launch);
    gamePanel.hidden = true;
    document.documentElement.removeAttribute('data-panel');
    if (portal.surface === 'panel') {
        // The panel shifts the canvas with CSS. Removing a transform does not
        // notify ResizeObserver after a phone rotates while the panel is open.
        scene.camera.refreshViewport();
        scene.panel = false;
        $('leaveRoom').disabled = false;
        scene.host.send({ type: 'visibility', visible: !document.hidden });
        attachInput(scene);
        canvas.focus({ preventScroll: true });
    } else void startVillage(scene.checkpoint, scene.room);
}

function openGame(portal, scene) {
    const frame = document.createElement('iframe');
    frame.title = scene.room.portal.name + ' · ' + portal.name;
    const launch = { frame, scene, portal };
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
    const panel = $('game-connection');
    launch.bridge = hostCommunityGame({
        frame,
        origin: new URL(portal.previewUrl).origin,
        action: portal.id,
        surface: portal.surface,
        onState(state, detail) {
            if (activeLaunch !== launch) return;
            gamePanel.dataset.bridge = state;
            const ready = state === 'ready';
            const stalled = state === 'delayed' || state === 'unresponsive';
            const saving = state === 'closing' || state === 'delayed';
            panel.hidden = ready;
            frame.inert = !ready;
            if (ready) frame.focus({ preventScroll: true });
            $('panelClose').disabled = !ready;
            $('waitMore').hidden = !stalled;
            $('game-retry').hidden = state !== 'failed' || launch.closing;
            $('back').hidden = state === 'closing';
            $('back').textContent = stalled || launch.closing ? '강제로 돌아가기' : '← 실내로';
            const status = {
                connecting: portal.name + ' 연결 중…',
                starting: portal.name + ' 준비 중…',
                closing: '변경 사항을 저장하고 있어요…',
                delayed:
                    '아직 저장 완료 응답이 없어요. 강제로 돌아가면 변경 사항이 사라질 수 있어요.',
                checking: '게임 응답을 다시 확인하고 있어요…',
                unresponsive: '게임이 응답하지 않아요. 잠시 기다리거나 실내로 돌아갈 수 있어요.',
                failed: detail || portal.name + ' 연결에 실패했어요.',
            };
            const message = status[state] ?? '';
            if ($('game-status').textContent !== message) $('game-status').textContent = message;
            if (saving) launch.closing = true;
        },
        onReturn: () => restoreVillage(launch),
    });
    frame.src = communityEntry(portal.previewUrl);
    gamePanel.append(frame);
    $('game-retry').onclick = () => {
        if (activeLaunch !== launch) return;
        removeLaunch(launch);
        openGame(portal, scene);
    };
}
$('panelClose').onclick = () => activeLaunch?.bridge.requestClose();
$('waitMore').onclick = () => activeLaunch?.bridge.wait();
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
