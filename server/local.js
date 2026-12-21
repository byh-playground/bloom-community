import { WebSocketServer } from 'ws';
import { createVillageCoordinator } from './coordinator.js';

export function attachVillageServer(httpServer) {
    const server = new WebSocketServer({
        server: httpServer,
        path: '/multiplayer',
        maxPayload: 280_000,
    });
    server.on('connection', createVillageCoordinator());
    return server;
}
