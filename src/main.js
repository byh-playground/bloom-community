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
    document.documentElement.dataset.scene = current.phase;
    if (current.phase !== 'village') delete document.documentElement.dataset.renderStats;
    $('action').disabled = current.phase !== 'village';
    $('retry').hidden = current.phase !== 'failed';
}
function reflectParty(member) {
    const count = residents.length - 1;
    $('party').textContent = member === null ? `혼자 · AI 주민 ${count}명` : '파티 2명 · AI 동료';
    $('action').textContent = member === null ? '손잡기' : '손 놓기';
}
function teardownVillage(scene) {
    hideEntry(scene);
    cancelAnimationFrame(scene.frame);
    scene.input?.dispose();
    scene.renderer?.dispose();
    scene.camera?.close();
    void scene.sound?.dispose();
}
async function fail(scene, error) {
    if (current !== scene) return;
    console.error(error);
    setCurrent({ phase: 'failed', checkpoint: scene.checkpoint });
    $('hint').textContent = '마을을 열지 못했어요. 다시 시도해 주세요.';
    delete document.documentElement.dataset.simulationMode;
    teardownVillage(scene);
    await scene.host?.close();
}
function hideEntry(scene) {
    clearTimeout(scene.hintTimer);
    entryHint.hidden = true;
    entryProgress.hidden = true;
    entryProgress.value = 0;
}
function entryEvent(scene, event) {
    if (event.type === 'entry-cancel') return hideEntry(scene);
    if (document.hidden) return;
    const portal = scene.portals.find((item) => item.id === event.id && item.previewUrl);
    if (!portal) return;
    if (event.type === 'enter') return void enterPortal(scene, portal);
    if (event.type === 'entry-hint') {
        if (!entryProgress.hidden) return;
        clearTimeout(scene.hintTimer);
        $('entryText').textContent =
            portal.name + ' · 입구에 ' + village.entryDelayMs / 1000 + '초간 서면 입장해요';
        scene.hintTimer = setTimeout(() => hideEntry(scene), 2000);
    } else {
        if (entryProgress.hidden) {
            clearTimeout(scene.hintTimer);
            $('entryText').textContent = portal.name + ' · 혼자 연습 입장 중';
            entryProgress.hidden = false;
        }
        entryProgress.value = event.progress;
    }
    if (entryHint.hidden) scene.sound?.play('gate');
    entryHint.hidden = false;
}
document.addEventListener('visibilitychange', () => {
    if (current.phase !== 'village') return;
    if (document.hidden) hideEntry(current);
    current.host.send({ type: 'visibility', visible: !document.hidden });
});
function onVillageEvent(scene, event) {
    if (current !== scene) return;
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
        const { command, pointerType, selections } = scene.input.sample();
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
                nowMs,
            });
            if (debug && stats) {
                const gate = scene.portals.find((p) => p.previewUrl);
                const lot = scene.portals.find((p) => !p.previewUrl);
                const audio = scene.sound?.snapshot();
                document.documentElement.dataset.renderStats = JSON.stringify({
                    tick: scene.poses.tick,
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
async function startVillage(checkpoint) {
    const scene = { phase: 'loading', checkpoint, member: null, frame: 0 };
    setCurrent(scene);
    $('hint').textContent = '마을 여는 중…';
    try {
        const map = await loadVillage();
        scene.portals = map.portals;
        const host = await createSimulationHost({
            runtimeModuleUrl: new URL('./simulation/runtime.js', import.meta.url),
            frameBytes: FRAME_BYTES,
            mode:
                globalThis.crossOriginIsolated && typeof SharedArrayBuffer === 'function'
                    ? 'shared'
                    : 'transfer',
            init: {
                checkpoint,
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
        scene.camera = createVillageCamera(canvas);
        residentAppearance ??= prepareResidentAppearance(residents);
        scene.renderer = createRenderer(canvas, residentAppearance, map);
        scene.sound = createVillageSound();
        scene.poses = createPoseView();
        scene.pacer = new FramePacer({ minHz: 60 });
        scene.input = createInput(canvas, $('stick'), {
            camera: scene.camera,
            pick: (x, y) => scene.renderer.pick(scene.camera, x, y),
            onRelease() {
                scene.lastInput = null;
                scene.touchRing = null;
                if (scene.phase === 'village') host.send({ type: 'release' });
            },
        });
        setCurrent(Object.assign(scene, { phase: 'village' }));
        if (checkpoint) canvas.focus({ preventScroll: true });
        document.documentElement.dataset.simulationMode = host.mode;
        $('hint').innerHTML = uiHint;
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
async function enterPortal(scene, portal) {
    setCurrent(Object.assign(scene, { phase: 'leaving' }));
    teardownVillage(scene);
    try {
        scene.checkpoint = await stopAndExport(scene);
        await scene.host.close();
        if (current !== scene) return;
        delete document.documentElement.dataset.simulationMode;
        openGame(portal, scene.checkpoint);
    } catch (error) {
        await fail(scene, error);
    }
}
$('action').addEventListener('click', () => {
    const scene = current;
    if (scene.phase !== 'village') return;
    scene.host.send({ type: 'party', attached: scene.member === null });
    canvas.focus({ preventScroll: true });
});
function restoreVillage(scene) {
    if (current !== scene || scene.phase !== 'game') return;
    scene.bridge?.close();
    scene.frame.remove();
    gamePanel.hidden = true;
    void startVillage(scene.checkpoint);
}
function openGame(portal, checkpoint) {
    const frame = document.createElement('iframe');
    frame.title = portal.name;
    const scene = { phase: 'game', frame, checkpoint };
    setCurrent(scene);
    gamePanel.hidden = false;
    const panel = $('game-connection');
    scene.bridge = hostCommunityGame({
        frame,
        origin: new URL(portal.previewUrl).origin,
        onState(state) {
            if (current !== scene) return;
            gamePanel.dataset.bridge = state;
            const ready = state === 'ready';
            panel.hidden = ready;
            frame.inert = !ready;
            $('game-status').textContent =
                state === 'failed'
                    ? portal.name + ' 연결에 실패했어요.'
                    : portal.name + ' 여는 중…';
            $('game-retry').hidden = state !== 'failed';
        },
        onReturn: () => restoreVillage(scene),
    });
    frame.src = communityEntry(portal.previewUrl);
    gamePanel.append(frame);
    $('game-retry').onclick = () => {
        if (current !== scene) return;
        scene.bridge.close();
        frame.remove();
        openGame(portal, checkpoint);
    };
}
$('back').addEventListener('click', () => {
    restoreVillage(current);
});
$('retry').addEventListener('click', () => {
    if (current.phase === 'failed') void startVillage(current.checkpoint);
});
void startVillage();
