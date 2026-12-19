export const W = 960;
export const H = 540;
export const residents = [
    { id: 'player', name: '나', color: '#99e6ec', start: [460, 337] },
    { id: 'mori', name: 'Mori', color: '#ffc38c', start: [505, 313] },
    { id: 'lumi', name: 'Lumi', color: '#ebaeed', start: [405, 269] },
    { id: 'pino', name: 'Pino', color: '#a8e19c', start: [537, 383] },
];
export const directions = [
    { action: 'up', key: 'W', arrow: 'ArrowUp', x: 0, y: -1 },
    { action: 'left', key: 'A', arrow: 'ArrowLeft', x: -1, y: 0 },
    { action: 'down', key: 'S', arrow: 'ArrowDown', x: 0, y: 1 },
    { action: 'right', key: 'D', arrow: 'ArrowRight', x: 1, y: 0 },
];
export const village = {
    tickRate: 20,
    maxCatchupSteps: 3,
    speedPxPerSecond: 125,
    bounds: { left: 35, right: W - 35, top: 65, bottom: H - 35 },
    selectionRadiusPx: 35,
    selectionOffsetYPx: 24,
    portalRadiusPx: 45,
    followGapPx: 42,
    stopRadiusPx: 8,
    wander: { x: W / 2, y: 322, radiusXPx: 127, radiusYPx: 62, xMs: 3300, yMs: 4100 },
    cursor: { xMs: 600, yMs: 700, radiusXPx: 45, radiusYPx: 20, liftPx: 45 },
};
export const portals = [
    {
        id: 'soulmori',
        x: 480,
        y: 146,
        name: '소울모리',
        color: '#b8a2ff',
        previewUrl: new URL('../../bloom-soulmori/', import.meta.url).href,
    },
    { id: 'rally-frontier', x: 190, y: 135, name: '쌀콩팡', color: '#f4cf82' },
    { id: 'numori', x: 770, y: 135, name: '넘모리', color: '#80d6c9' },
    { id: 'janggimori', x: 190, y: 425, name: '장기모리', color: '#f2a1a1' },
    { id: 'pinmori', x: 770, y: 425, name: '핀모리', color: '#8fb9ff' },
];
