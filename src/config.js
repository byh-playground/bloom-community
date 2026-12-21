export const W = 960;
export const H = 552;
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
export const residentScale = 0.7;
export const village = {
    tickRate: 20,
    entryDelayMs: 1000,
    maxCatchupSteps: 3,
    speedPxPerSecond: 125,
    bounds: { left: 35, right: W - 35, top: 65, bottom: H - 35 },
    selectionOffsetYPx: 24 * residentScale,
    followGapPx: 42 * residentScale,
    stopRadiusPx: 8 * residentScale,
    wander: { x: W / 2, y: 322, radiusXPx: 127, radiusYPx: 62, xMs: 3300, yMs: 4100 },
    cursor: { xMs: 600, yMs: 700, radiusXPx: 45, radiusYPx: 20, liftPx: 45 },
};
