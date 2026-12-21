import { CHANNEL_PROTOCOL } from '../channel.js';

const reconnectMs = 30_000;
const attemptMs = 10_000;

function endpoint() {
    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
        const url = new URL('/multiplayer', location.origin);
        url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        return url.href;
    }
    return 'wss://bloom-community-mesh.byh-playground.workers.dev/multiplayer';
}

function sessionError(code) {
    const reason = {
        'version-mismatch': '마을이 업데이트됐어요. 새로고침해 주세요.',
        'invalid-session': '마을 접속 시간이 만료됐어요. 다시 입장해 주세요.',
        'already-connected': '기존 마을 연결이 아직 열려 있어요. 잠시 후 다시 시도해 주세요.',
        'reconnect-timeout': '마을에 연결할 수 없어요. 네트워크를 확인하고 다시 시도해 주세요.',
    };
    return Object.assign(new Error(reason[code] ?? '마을 접속 요청이 거절됐어요.'), { code });
}

export function createVillageSession({
    avatar,
    onRoster,
    onSignal,
    onTravel,
    onError,
    onDisconnect,
}) {
    const url = endpoint();
    const key = 'bloom-community:seat:' + CHANNEL_PROTOCOL + ':' + url;
    let socket;
    let roster;
    let pending;
    let isAway = false;
    let spawn;
    let timer;
    let deadline = 0;
    let attempt = 0;

    function send(packet) {
        if (socket?.readyState !== WebSocket.OPEN) return false;
        socket.send(JSON.stringify(packet));
        return true;
    }

    function detach() {
        clearTimeout(timer);
        const old = socket;
        socket = null;
        roster = null;
        old?.close();
    }

    function close(error = new DOMException('Village session closed', 'AbortError')) {
        detach();
        deadline = attempt = 0;
        pending?.reject(error);
        pending = null;
    }

    function fail(error) {
        close(error);
        onError(error);
    }

    function retry(code = 'reconnect-timeout') {
        const connected = Boolean(roster);
        detach();
        deadline ||= Date.now() + reconnectMs;
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
            fail(sessionError(code));
            return;
        }
        const delay = Math.min(250 * 2 ** attempt++, 2000, remaining);
        timer = setTimeout(() => {
            if (Date.now() >= deadline) fail(sessionError(code));
            else connect();
        }, delay);
        if (connected) onDisconnect();
    }

    function receive(packet) {
        switch (packet.type) {
            case 'error':
                if (packet.code === 'already-connected') return retry(packet.code);
                if (packet.code === 'invalid-session') sessionStorage.removeItem(key);
                fail(sessionError(packet.code));
                break;
            case 'roster': {
                clearTimeout(timer);
                deadline = attempt = 0;
                roster = packet;
                const self = packet.seats.find((seat) => seat.controlSeat === packet.you);
                onRoster(packet);
                if (self && !self.away && !isAway) {
                    pending?.resolve(packet);
                    pending = null;
                }
                break;
            }
            case 'game-signal':
            case 'travel':
            case 'travel-cancel':
            case 'hall-prepare':
            case 'hall-cancel':
            case 'hall-left':
            case 'hall':
                onTravel(packet);
                break;
            case 'mesh-signal':
                onSignal(packet);
                break;
        }
    }

    function connect() {
        deadline ||= Date.now() + reconnectMs;
        let ws;
        let ticket;
        try {
            ticket = sessionStorage.getItem(key);
            ws = new WebSocket(url);
        } catch (error) {
            fail(error);
            return;
        }
        socket = ws;
        timer = setTimeout(() => retry(), Math.min(attemptMs, deadline - Date.now()));
        ws.onopen = () => {
            if (ws !== socket) return;
            send({
                type: 'join',
                protocol: CHANNEL_PROTOCOL,
                avatar,
                ticket,
                away: isAway,
                spawn,
            });
        };
        ws.onmessage = ({ data }) => {
            if (ws !== socket) return;
            let packet;
            try {
                packet = JSON.parse(data);
                if (packet.type === 'welcome') sessionStorage.setItem(key, packet.ticket);
            } catch (error) {
                fail(error);
                return;
            }
            receive(packet);
        };
        ws.onclose = ({ code, reason }) => {
            if (ws !== socket) return;
            if (code === 4409) fail(sessionError('version-mismatch'));
            else if (code === 4001) receive({ type: 'error', code: reason });
            else retry();
        };
    }

    function join(point) {
        if (pending) return pending.promise;
        if (roster && !isAway) return Promise.resolve(roster);
        spawn = point;
        isAway = false;
        const request = Promise.withResolvers();
        pending = request;
        if (!socket && !deadline) connect();
        else send({ type: 'away', away: false, spawn });
        return request.promise;
    }

    function away() {
        isAway = true;
        spawn = undefined;
        send({ type: 'away', away: true });
    }

    return {
        join,
        away,
        send,
        close,
        get roster() {
            return roster;
        },
    };
}
