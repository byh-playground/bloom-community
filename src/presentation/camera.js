import { CameraViewport } from '../../vendor/camera.js';
import { H, W } from '../config.js';

export function createVillageCamera(canvas) {
    const view = new CameraViewport();
    const point = {};
    let lastMs;
    let needsSnap = true;
    const clamp = (value, half, size) => Math.max(half, Math.min(size - half, value));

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
        // Scale portrait by height and landscape by width. No letterbox or independently scaled pick surface.
        view.setCamera({ zoom: Math.max(width / W, height / H) * 1.14 });
        view.resizeCanvas(canvas);
        needsSnap = true;
    }
    const observer = new ResizeObserver(resize);
    resize();
    observer.observe(canvas);

    return {
        get viewport() {
            return view;
        },
        follow(player, nowMs) {
            const { zoom } = view.camera;
            const x = clamp(player.x, view.width / (2 * zoom), W);
            const y = clamp(player.y - 38, view.height / (2 * zoom), H);
            view.follow(x, y, lastMs === undefined ? 0 : nowMs - lastMs, needsSnap ? 0 : 90);
            lastMs = nowMs;
            needsSnap = false;
        },
        worldPoint(x, y) {
            return view.screenToPlaneInto(x, y, point);
        },
        project(x, y) {
            return view.planeToScreenInto(x, y, {});
        },
        close() {
            observer.disconnect();
        },
    };
}
