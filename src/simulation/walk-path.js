export function contains(rect, x, y) {
    return x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;
}

// Clip a segment against the same half-open rectangles used by manual movement.
function crosses(a, b, rect) {
    let near = 0,
        far = 1;
    for (const axis of ['x', 'y']) {
        const low = rect[axis],
            high = low + (axis === 'x' ? rect.width : rect.height);
        const delta = b[axis] - a[axis];
        if (!delta) {
            if (a[axis] < low || a[axis] >= high) return false;
            continue;
        }
        const u = (low - a[axis]) / delta,
            v = (high - a[axis]) / delta;
        near = Math.max(near, Math.min(u, v));
        far = Math.min(far, Math.max(u, v));
        if (near >= far) return false;
    }
    return true;
}
const distance = (a, b) => Math.sqrt((b.x - a.x) ** 2 + (b.y - a.y) ** 2);

// The walkable area is a rectangle with static rectangular obstacles. Route
// around visible corners only when the direct walk is blocked.
export function walkPath(start, goal, bounds, blocks) {
    const open = ({ x, y }) =>
        x >= bounds.left &&
        x <= bounds.right &&
        y >= bounds.top &&
        y <= bounds.bottom &&
        !blocks.some((r) => contains(r, x, y));
    const clear = (a, b) => !blocks.some((r) => crosses(a, b, r));
    if (!open(goal)) return [];
    if (clear(start, goal)) return [goal];

    const candidates = [goal];
    for (const r of blocks) {
        for (const x of [r.x - 1, r.x + r.width + 1]) {
            for (const y of [r.y - 1, r.y + r.height + 1]) {
                if (open({ x, y })) candidates.push({ x, y });
            }
        }
    }
    const pending = new Set(candidates);
    const cost = new Map([[start, 0]]),
        previous = new Map();
    let current = start;
    while (current) {
        let best = Infinity,
            next;
        for (const point of pending) {
            const via = cost.get(current) + distance(current, point);
            if (via < (cost.get(point) ?? Infinity) && clear(current, point)) {
                cost.set(point, via);
                previous.set(point, current);
            }
            const estimate = cost.get(point) + distance(point, goal);
            if (estimate < best) {
                best = estimate;
                next = point;
            }
        }
        if (next === goal) {
            const path = [];
            for (let p = goal; p !== start; p = previous.get(p)) path.push(p);
            return path.reverse();
        }
        pending.delete(next);
        current = next;
    }
    return [];
}
