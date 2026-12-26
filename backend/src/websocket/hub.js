import { STATUS_CODES } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import Match from "../models/Match.js";
import Ball from "../models/Ball.js";
import { matchEvents } from "../simulator/demo.js";

function limit(name, fallback) {
    const number = Number(process.env[name] ?? fallback);
    if (!Number.isSafeInteger(number) || number < 1 || number > 2147483647) {
        throw new Error("Invalid " + name);
    }
    return number;
}

function reject(socket, code) {
    socket.end(`HTTP/1.1 ${code} ${STATUS_CODES[code]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

function encodeBall({ nextScoreboard, ...ball }) {
    return JSON.stringify({ ...ball, type: "ball" });
}

export function attachHub(server) {
    const maxClients = limit("WS_MAX_CLIENTS", 500);
    const maxBytes = limit("WS_MAX_BUFFER_BYTES", 1048576);
    const maxPending = limit("WS_MAX_PENDING", 1000);
    const batch = limit("WS_REPLAY_BATCH", 100);
    const heartbeatMs = limit("WS_HEARTBEAT_MS", 30000);
    const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
    const groups = new Map();
    const upgrading = new Set();
    let closing = false;

    function send(ws, text) {
        if (ws.readyState !== WebSocket.OPEN) return false;
        if (ws.bufferedAmount + Buffer.byteLength(text) > maxBytes) {
            ws.close(1013, "Slow client, reconnect with since");
            return false;
        }
        try {
            ws.send(text, error => {
                if (error) ws.terminate();
            });
            return true;
        } catch {
            ws.terminate();
            return false;
        }
    }

    function queueBall(ws, seq, text) {
        if (seq <= ws.lastSeq) return true;
        if (seq !== ws.lastSeq + 1) {
            ws.close(1013, "Sequence gap, reconnect with since");
            return false;
        }
        if (!send(ws, text)) return false;
        ws.lastSeq = seq;
        return true;
    }

    function onBall(ball) {
        const group = groups.get(ball.matchId);
        if (!group) return;
        const text = encodeBall(ball);
        for (const ws of group) {
            if (ws.readyState !== WebSocket.OPEN || ball.seq <= ws.lastSeq) continue;
            if (!ws.pending) queueBall(ws, ball.seq, text);
            else if (ws.pending.size >= maxPending) ws.close(1013, "Replay backlog, reconnect with since");
            else ws.pending.set(ball.seq, text);
        }
    }

    async function replay(ws, matchId) {
        while (ws.readyState === WebSocket.OPEN) {
            const balls = await Ball.find({ matchId, seq: { $gt: ws.lastSeq } }, "-_id")
                .sort({ seq: 1 }).limit(batch).lean();
            for (const ball of balls) {
                if (!queueBall(ws, ball.seq, encodeBall(ball))) return;
                ws.pending.delete(ball.seq);
            }
            if (balls.length < batch) break;
        }
        if (ws.readyState !== WebSocket.OPEN) return;
        // No await between draining the buffer and switching to live delivery.
        for (const [seq, text] of [...ws.pending].sort(([a], [b]) => a - b)) {
            if (!queueBall(ws, seq, text)) return;
        }
        ws.pending = null;
    }

    function subscribe(ws, matchId, since) {
        ws.alive = true;
        ws.pending = new Map();
        ws.lastSeq = since;
        if (!groups.has(matchId)) groups.set(matchId, new Set());
        const group = groups.get(matchId);
        group.add(ws);
        ws.on("pong", () => { ws.alive = true; });
        ws.on("message", () => ws.close(1008, "Read-only feed"));
        ws.on("error", () => ws.terminate());
        ws.once("close", () => {
            group.delete(ws);
            if (!group.size) groups.delete(matchId);
        });
        replay(ws, matchId).catch(() => ws.close(1011, "Replay unavailable"));
    }

    async function upgrade(req, socket, head) {
        socket.on("error", () => socket.destroy());
        if (closing || upgrading.size + wss.clients.size >= maxClients) return reject(socket, 503);
        upgrading.add(socket);
        try {
            if (req.url.split("?")[0] !== "/ws") return reject(socket, 404);
            const params = new URL(req.url, "http://localhost").searchParams;
            const id = params.get("matchId");
            const since = params.get("since") ?? "0";
            if (!id || id.trim() !== id || params.getAll("matchId").length !== 1 ||
                params.getAll("since").length > 1 || !/^\d+$/.test(since) || !Number.isSafeInteger(Number(since))) {
                return reject(socket, 400);
            }
            if (!await Match.exists({ matchId: id })) return reject(socket, 404);
            if (!closing && !socket.destroyed) {
                wss.handleUpgrade(req, socket, head, ws => subscribe(ws, id, Number(since)));
            }
        } catch {
            if (!socket.destroyed) reject(socket, 503);
        } finally {
            upgrading.delete(socket);
        }
    }

    const timer = setInterval(() => {
        for (const ws of wss.clients) {
            if (!ws.alive) ws.terminate();
            else if (ws.readyState === WebSocket.OPEN) {
                ws.alive = false;
                ws.ping();
            }
        }
    }, heartbeatMs);
    server.on("upgrade", upgrade);
    matchEvents.on("ball", onBall);

    return {
        get groupCount() { return groups.size; },
        hasViewers: matchId => groups.has(matchId),
        broadcast(matchId, event) {
            if (event.type === "ball") throw new Error("Use persisted ball events");
            const text = JSON.stringify({ ...event, matchId });
            for (const ws of groups.get(matchId) ?? []) send(ws, text);
        },
        async close() {
            closing = true;
            clearInterval(timer);
            server.off("upgrade", upgrade);
            matchEvents.off("ball", onBall);
            for (const socket of upgrading) socket.destroy();
            for (const ws of wss.clients) ws.close(1001, "Server shutting down");
            const force = setTimeout(() => {
                for (const ws of wss.clients) ws.terminate();
            }, 2000);
            await new Promise(resolve => wss.close(resolve));
            clearTimeout(force);
        }
    };
}
