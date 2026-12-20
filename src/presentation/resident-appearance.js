import { hats, scarves } from './avatar-art.js';
import { getAvatar, makeAvatarAssignments } from './avatar-catalog.js';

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
    return residents.map((resident) => {
        const avatar = getAvatar(ids[resident.id]);
        const hat = [hats.beret, hats.sprout, hats.crown][avatar.body % 3];
        const scarf = avatar.palette % 2 ? scarves.violet : scarves.coral;
        return { ...resident, avatar, hat, scarf };
    });
}
