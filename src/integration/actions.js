import { W, H } from '../config.js';

const icons = ['book', 'star', 'armor', 'sword', 'group'];
const slots = [
    [350, 180],
    [480, 180],
    [610, 180],
    [382, 300],
    [578, 300],
];
export function readActions(actions) {
    const ids = new Set(['exit']);
    if (!Array.isArray(actions) || !actions.length || actions.length > slots.length)
        throw Error('Invalid action count');
    return actions.map(({ id, name, surface, icon, color }) => {
        if (
            typeof id !== 'string' ||
            !/^[a-z][a-z0-9-]{0,47}$/.test(id) ||
            ids.has(id) ||
            typeof name !== 'string' ||
            !name.trim() ||
            name.length > 16 ||
            !['panel', 'game'].includes(surface) ||
            !icons.includes(icon) ||
            !/^#[0-9a-f]{6}$/i.test(color)
        )
            throw Error('Invalid game action');
        ids.add(id);
        return { id, name, surface, icon, color };
    });
}
export function hallMap(portal) {
    const ground = document.createElement('canvas');
    ground.width = W;
    ground.height = H;
    const actions = [
        ...portal.actions,
        { id: 'exit', name: '광장으로', surface: 'exit', color: '#ffdfa0', icon: 'exit' },
    ];
    const portals = actions.map((action, i) => {
        const [x, y] = action.surface === 'exit' ? [480, 430] : slots[i];
        return {
            ...action,
            x,
            y,
            previewUrl: portal.previewUrl,
            door: { x: x - 26, y: y - 26, width: 52, height: 52 },
        };
    });
    return { indoor: true, ground, blocks: [], buildings: [], portals };
}
