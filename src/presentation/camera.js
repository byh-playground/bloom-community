import { CameraViewport } from '../../vendor/camera.js';

const rad = Math.PI / 180;

const homeYaw = 10 * rad;
const distance = 460;
const swingLimit = 45 * rad;
const turnRate = 90 * rad;
const clamp = (x, low, high) => Math.min(high, Math.max(low, x));

// Coordinates share the simulation's east/south plane. Elevation is positive up.
// The viewport owns backing dimensions and smooth follow. The same pinhole basis
// drives mesh projection, CSS overlays and pointer-to-ground intersections.
export function createVillageCamera(canvas, bounds) {
    const indoor = !!bounds;
    const centreX = indoor ? (bounds.left + bounds.right) / 2 : 0;
    const centreY = indoor ? (bounds.top + bounds.bottom) / 2 : 0;
    const pitch = (indoor ? 48 : 25) * rad,
        sp = Math.sin(pitch),
        cp = Math.cos(pitch);
    const view = new CameraViewport();
    const reduced = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
    const keys = new Set();
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    const eye = { x: 0, y: 0, z: 0 };
    const right = { x: 1, y: 0, z: 0 };
    const up = { x: 0, y: 0, z: cp };
    const forward = { x: 0, y: 0, z: -sp };
    let focal, targetHeight, lastMs;
    let yaw = indoor ? 0 : homeYaw;
    let drag = null,
        turn = 0;
    let anchor = yaw;
    let swing = 0;
    let swingX, swingY;
    let blockedMs = 0;
    let clearMs = 0;
    let obstruction = 0;
    let manualUntil = 0;
    let reset = false;

    function updateBasis() {
        const sin = Math.sin(yaw);
        const cos = Math.cos(yaw);
        right.x = cos;
        right.y = -sin;
        up.x = -sin * sp;
        up.y = -cos * sp;
        forward.x = -sin * cp;
        forward.y = -cos * cp;
        eye.x = view.camera.x - forward.x * distance;
        eye.y = view.camera.y - forward.y * distance;
        eye.z = targetHeight + sp * distance;
    }

    function resize() {
        const { width, height, left, top } = canvas.getBoundingClientRect();
        if (!width || !height) return;
        view.setViewport({
            width,
            height,
            left,
            top,
            dpr: Math.min(globalThis.devicePixelRatio || 1, 2),
        });
        view.resizeCanvas(canvas);
        const landscape = clamp((width / height - 0.45) / 0.75, 0, 1);
        const fov = (58 - 18 * landscape) * rad;
        focal = height / (2 * Math.tan(fov / 2));
        targetHeight = (height * 0.1 * distance) / (focal * cp - height * 0.1 * sp);
        if (indoor) {
            targetHeight = 0;
            // Fit the nearer edge as well as the far wall in portrait and landscape.
            const halfDepth = (bounds.bottom - bounds.top) / 2;
            const near = distance - halfDepth * cp;
            focal =
                near *
                Math.min(
                    width / (bounds.right - bounds.left + 24),
                    height / (2 * halfDepth * sp + 68),
                );
        }
        updateBasis();
    }

    function follow(player, nowMs) {
        if (indoor) {
            view.follow(centreX, centreY, 0, 0);
            updateBasis();
            return;
        }
        const dt = lastMs === undefined ? 0 : clamp(nowMs - lastMs, 0, 100);
        view.follow(player.x, player.y, dt, lastMs === undefined || reduced.matches ? 0 : 100);
        lastMs = nowMs;
        const input = Number(keys.has('KeyQ')) - Number(keys.has('KeyE'));
        if (input || reset || turn) {
            yaw = reset ? 0 : yaw + turn + (input * turnRate * dt) / 1000;
            turn = 0;
            reset = false;
            anchor = yaw;
            manualUntil = nowMs + 2500;
            blockedMs = clearMs = swing = 0;
        } else if (!reduced.matches && nowMs >= manualUntil) {
            blockedMs = obstruction ? blockedMs + dt : 0;
            clearMs = obstruction ? 0 : clearMs + dt;
            if (blockedMs > 350 && !swing) {
                swing = obstruction * swingLimit;
                swingX = player.x;
                swingY = player.y;
            }
            // Stay in the cleared view until the player leaves the obstruction.
            // A timeout alone would swing back into the same roof over and over.
            if (swing && clearMs > 1200 && Math.hypot(player.x - swingX, player.y - swingY) > 48)
                swing = 0;
            const delta = (anchor + swing - yaw) * -Math.expm1(-dt / 320);
            const limit = (65 * rad * dt) / 1000;
            yaw += clamp(delta, -limit, limit);
        }
        updateBasis();
    }

    function project(x, y, z = 0) {
        const dx = x - eye.x,
            dy = y - eye.y,
            dz = z - eye.z;
        const depth = dx * forward.x + dy * forward.y + dz * forward.z;
        const scale = focal / Math.max(depth, 0.5);
        return {
            x: view.width / 2 + scale * (dx * right.x + dy * right.y),
            y: view.height / 2 - scale * (dx * up.x + dy * up.y + dz * up.z),
            scale,
            depth,
        };
    }

    function worldPoint(clientX, clientY, z = 0) {
        const u = (clientX - view.left - view.width / 2) / focal;
        const v = (view.height / 2 - clientY + view.top) / focal;
        // Sky rays have no ground hit. Keep them far outside the interactive map.
        const drop = -(forward.z + v * up.z);
        const depth = drop > 0 ? Math.min(5000, (eye.z - z) / drop) : 5000;
        return {
            x: eye.x + depth * (forward.x + u * right.x + v * up.x),
            y: eye.y + depth * (forward.y + u * right.y + v * up.y),
        };
    }

    globalThis.addEventListener(
        'keydown',
        (event) => {
            if (event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;
            if (event.code === 'KeyR') reset = true;
            if (event.code === 'KeyQ' || event.code === 'KeyE') keys.add(event.code);
        },
        options,
    );
    globalThis.addEventListener('keyup', (event) => keys.delete(event.code), options);
    canvas.addEventListener(
        'pointerdown',
        (e) => {
            if (e.pointerType === 'touch' && !drag) drag = { id: e.pointerId, x: e.clientX };
        },
        options,
    );
    canvas.addEventListener(
        'pointermove',
        (e) => {
            if (e.pointerId !== drag?.id) return;
            const dx = e.clientX - drag.x;
            if (!drag.active && Math.abs(dx) < 12) return;
            drag.active = true;
            turn += (dx * Math.PI) / view.width;
            drag.x = e.clientX;
        },
        options,
    );
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        canvas.addEventListener(
            event,
            (e) => {
                if (drag?.id === e.pointerId) drag = null;
            },
            options,
        );
    }
    globalThis.addEventListener(
        'blur',
        () => {
            keys.clear();
            drag = null;
            turn = 0;
        },
        options,
    );
    const observer = new ResizeObserver(resize);
    resize();
    observer.observe(canvas);
    return {
        get viewport() {
            return this;
        },
        get width() {
            return view.width;
        },
        get height() {
            return view.height;
        },
        get dpr() {
            return view.dpr;
        },
        get yaw() {
            return yaw;
        },
        get focal() {
            return focal;
        },
        pitch,
        eye,
        right,
        up,
        forward,
        refreshViewport: resize,
        follow,
        project,
        worldPoint,
        setOccluded(blocked, sign = 1) {
            obstruction = blocked ? (sign < 0 ? -1 : 1) : 0;
        },
        close() {
            listeners.abort();
            observer.disconnect();
        },
    };
}
