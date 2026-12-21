import { hats, scarves } from './avatar-art.js';
import { CHANNEL_CAPACITY } from '../channel.js';
import { AVATAR_CATALOG, getAvatar, makeAvatarAssignments } from './avatar-catalog.js';

const appearanceKey = 'bloom-community.avatar.v1';

export function prepareResidentAppearance(residents) {
    const localId = residents[0].id;
    const npcIds = residents.slice(1).map(({ id }) => id);
    const reserved = makeAvatarAssignments(npcIds);
    let saved;
    try {
        const id = globalThis.localStorage.getItem(appearanceKey);
        if (!Object.values(reserved).includes(id)) saved = getAvatar(id);
    } catch (error) {
        if (error.name !== 'SecurityError') throw error;
    }
    // Guest identity is browser-local, not an authenticated account or a room reservation.
    let player = saved?.id;
    if (!player) {
        const guest = globalThis.crypto.randomUUID();
        player = makeAvatarAssignments([guest], reserved)[guest];
    }
    const ids = { ...reserved, [localId]: player };
    if (!saved) {
        try {
            globalThis.localStorage.setItem(appearanceKey, player);
        } catch (error) {
            if (error.name !== 'SecurityError' && error.name !== 'QuotaExceededError') throw error;
        }
    }
    return residents.map((resident) => dress(resident, getAvatar(ids[resident.id])));
}

function dress(resident, avatar) {
    const hat = [hats.beret, hats.sprout, hats.crown][avatar.body % 3];
    const scarf = avatar.palette % 2 ? scarves.violet : scarves.coral;
    return { ...resident, avatar, hat, scarf };
}

// Each seat keeps its own label and cursor color regardless of the active roster order.
export const seatLabels = Array.from({ length: CHANNEL_CAPACITY }, (_, index) => ({
    name: 'P' + String(index + 1).padStart(2, '0'),
    color: `hsl(${(index * 137) % 360} 85% 79%)`,
}));

export function multiplayerAppearance(baseAppearance, others) {
    return baseAppearance.concat(
        others.map(({ controlSeat, index, avatar }) => {
            if (!seatLabels[index] || !AVATAR_CATALOG[avatar])
                throw new RangeError('Invalid resident appearance');
            return dress(
                { id: controlSeat, seatIndex: index, ...seatLabels[index] },
                AVATAR_CATALOG[avatar],
            );
        }),
    );
}
