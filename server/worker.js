import { DurableObject } from 'cloudflare:workers';
import { CHANNEL_PROTOCOL } from '../src/channel.js';
import { createVillageCoordinator } from './coordinator.js';

// A single admission queue serializes channel allocation and ticket claims.
export class VillageDirectory extends DurableObject {
    #connect = createVillageCoordinator();

    fetch() {
        const [client, server] = Object.values(new globalThis.WebSocketPair());
        server.accept();
        this.#connect(server);
        return new globalThis.Response(null, { status: 101, webSocket: client });
    }
}

export default {
    fetch(request, env) {
        const path = new globalThis.URL(request.url).pathname;
        if (path === '/health')
            return globalThis.Response.json({
                ok: true,
                available: true,
                protocol: CHANNEL_PROTOCOL,
                commit: env.BLOOM_RELAY_COMMIT,
            });
        if (path !== '/multiplayer') return new globalThis.Response(null, { status: 404 });
        if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
            return new globalThis.Response(null, { status: 426 });
        }
        return env.VILLAGE_DIRECTORY.getByName('village').fetch(request);
    },
};
