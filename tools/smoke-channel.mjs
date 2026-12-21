import assert from 'node:assert/strict';
import { CHANNEL_PROTOCOL } from '../src/channel.js';

const url = new URL(process.env.RELAY_HEALTH_URL);
assert.ok(['https:', 'http:'].includes(url.protocol) && url.pathname === '/health');
url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
url.pathname = '/multiplayer';

// An away seat exercises admission without becoming the host or opening RTC peers.
const socket = new WebSocket(url);
const timeout = setTimeout(() => {
    console.error('Village admission timed out');
    process.exit(1);
}, 15_000);

try {
    await new Promise((resolve, reject) => {
        let welcomed = false;
        let left = false;
        socket.onopen = () => {
            socket.send(
                JSON.stringify({ type: 'join', protocol: CHANNEL_PROTOCOL, avatar: 0, away: true }),
            );
        };
        socket.onmessage = ({ data }) => {
            const packet = JSON.parse(data);
            if (packet.type === 'welcome') {
                welcomed = typeof packet.ticket === 'string' && packet.ticket.length > 0;
            } else if (packet.type === 'roster' && !left) {
                if (
                    !welcomed ||
                    !packet.seats.some((seat) => seat.controlSeat === packet.you && seat.away)
                ) {
                    reject(new Error('Missing authenticated away seat'));
                    return;
                }
                left = true;
                socket.send(JSON.stringify({ type: 'leave' }));
            } else if (packet.type === 'error') {
                reject(new Error('Village join refused'));
            }
        };
        socket.onerror = () => reject(new Error('Village WebSocket failed'));
        socket.onclose = ({ code }) => {
            if (left && code === 1000) resolve();
            else reject(new Error('Unexpected village disconnect ' + code));
        };
    });
    console.log('Village admission and explicit leave passed');
} finally {
    clearTimeout(timeout);
    socket.close();
}
