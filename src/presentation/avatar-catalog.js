// These three slots are fixed art IDs (not positions in a shuffled array).
// All current hats and torso overlays share the resident rig; none covers the hand sockets.
export const AVATAR_CATALOG = Object.freeze(
    Array.from({ length: 192 }, (_, i) => {
        const body = Math.floor(i / 32);
        const head = Math.floor(i / 4) % 8;
        const outfit = i % 4;
        return Object.freeze({
            id: `v1-b${body}h${head}o${outfit}`,
            body,
            head,
            outfit,
            palette: (3 * body + 5 * head + outfit) % 8,
        });
    }),
);
const byId = new Map(AVATAR_CATALOG.map((a) => [a.id, a]));
export const getAvatar = (id) => byId.get(id);

// Favor the broad outline before the clothing cut. Colors never break shape ties.
const distance = (a, b) =>
    5 * (a.body !== b.body) + 3 * (a.head !== b.head) + 2 * (a.outfit !== b.outfit);

// Stable tie-break offset only. It is not the identity, the persistent ID or a random source.
function offset(key) {
    let sum = 0;
    for (const char of key) sum = (Math.imul(sum, 31) + char.codePointAt(0)) >>> 0;
    return sum % AVATAR_CATALOG.length;
}

export function makeAvatarAssignments(residentIds, previous = {}) {
    const result = Object.assign(Object.create(null), previous);
    const available = new Set(AVATAR_CATALOG);
    const nearest = new Map(AVATAR_CATALOG.map((a) => [a, Infinity]));
    const reserve = (avatar) => {
        if (!available.delete(avatar)) throw new TypeError('Unknown or duplicate reserved avatar');
        for (const a of available) nearest.set(a, Math.min(nearest.get(a), distance(avatar, a)));
    };
    for (const id of Object.values(result)) reserve(getAvatar(id));
    const ids = [...new Set(residentIds)];
    if (!ids.every((id) => typeof id === 'string' && id.length))
        throw new TypeError('Expected nonempty resident ID');
    for (const id of ids.sort()) {
        if (Object.hasOwn(result, id)) continue;
        if (!available.size) throw new RangeError('No unused resident shapes');
        let winner;
        let score = -1;
        const start = offset(id);
        for (let j = 0; j < AVATAR_CATALOG.length; j++) {
            const a = AVATAR_CATALOG[(start + j) % AVATAR_CATALOG.length];
            if (available.has(a) && nearest.get(a) > score) {
                winner = a;
                score = nearest.get(a);
            }
        }
        reserve(winner);
        result[id] = winner.id;
    }
    return result;
}
