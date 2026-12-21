export const assetTimeoutMs = 8000;

export function check(ok, detail) {
    if (!ok) throw new Error('Invalid village asset: ' + detail);
}

export async function asset(url, signal) {
    check(url.origin === location.origin, url);
    // Keep the same-origin guard and use the browser's fetch preload mode.
    const response = await fetch(url, { signal, redirect: 'error' });
    if (!response.ok) throw new Error(response.status + ' ' + url);
    return response;
}

export function surface(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    return ctx;
}

export function vector(value, size) {
    return Array.isArray(value) && value.length === size && value.every(Number.isFinite);
}

export function validRegion(uv, sheet) {
    return (
        !!sheet &&
        vector(uv, 4) &&
        uv[0] >= 0 &&
        uv[1] >= 0 &&
        uv[2] > 0 &&
        uv[3] > 0 &&
        uv[0] + uv[2] <= sheet.width &&
        uv[1] + uv[3] <= sheet.height
    );
}
export function validFace(face, sheet) {
    return (
        Array.isArray(face?.points) &&
        face.points.length === 4 &&
        face.points.every((point) => vector(point, 3)) &&
        validRegion(face.uv, sheet) &&
        (face.light === undefined ||
            (Number.isFinite(face.light) && face.light >= 0 && face.light <= 1))
    );
}
export async function png(url, file, signal) {
    check(typeof file === 'string' && /^[a-zA-Z0-9_-]+\.png$/.test(file), url);
    const response = await asset(new URL(file, url), signal);
    const bitmap = await createImageBitmap(await response.blob());
    try {
        const sheet = surface(bitmap.width, bitmap.height);
        sheet.drawImage(bitmap, 0, 0);
        return sheet.canvas;
    } finally {
        bitmap.close();
    }
}
