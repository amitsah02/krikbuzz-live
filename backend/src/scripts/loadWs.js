import { setTimeout as wait } from "node:timers/promises";
import { WebSocket } from "ws";

const url = new URL(process.argv[2] ?? "ws://localhost:5000/ws?matchId=demo");
const matchId = url.searchParams.get("matchId");
const api = new URL("/api/matches", url);
api.protocol = url.protocol === "wss:" ? "https:" : "http:";
const clients = [];
let failure;

async function currentSeq() {
    const response = await fetch(api, { signal: AbortSignal.timeout(10000) });
    const { matches } = await response.json();
    return matches.find(match => match.matchId === matchId).lastSeq;
}

async function until(condition) {
    const deadline = Date.now() + 90000;
    while (!condition()) {
        if (failure) throw failure;
        if (Date.now() > deadline) throw new Error("Timed out waiting for connections or deliveries");
        await wait(10);
    }
    if (failure) throw failure;
}

function connect(client) {
    url.searchParams.set("since", client.last);
    const ws = new WebSocket(url, { handshakeTimeout: 10000 });
    client.ws = ws;
    client.paused = false;
    ws.on("message", raw => {
        const received = Date.now();
        try {
            const ball = JSON.parse(raw);
            if (ball.type !== "ball") return;
            if (ball.matchId !== matchId || ball.seq !== client.last + 1) {
                throw new Error(`Client ${client.id}: expected ${client.last + 1}, received ${ball.seq}`);
            }
            const latency = received - Date.parse(ball.timestamp);
            if (!Number.isFinite(latency)) throw new Error("Invalid ball timestamp");
            client.times.set(ball.seq, latency);
            client.last = ball.seq;
        } catch (error) {
            failure ??= error;
        }
    });
    ws.on("error", error => { failure ??= error; });
    ws.on("close", () => {
        if (!client.paused) failure ??= new Error("Unexpected disconnect: " + client.id);
    });
}

try {
    const initial = await currentSeq();
    for (let id = 1; id <= 50; id++) {
        const client = { id, last: initial, times: new Map() };
        clients.push(client);
        connect(client);
    }
    await until(() => clients.every(c => c.ws.readyState === WebSocket.OPEN && c.last > initial));
    console.log("50 clients connected and warmed up");
    const baseline = await currentSeq();
    await until(() => clients.every(c => c.last >= baseline + 10));
    const times = clients.flatMap(c => Array.from({ length: 10 }, (_, i) => c.times.get(baseline + i + 1)));
    times.sort((a, b) => a - b);
    const passed = times.every(ms => ms >= 0 && ms <= 1000);
    console.log({
        clients: clients.length, firstSeq: baseline + 1, lastSeq: baseline + 10, receipts: times.length,
        minMs: times[0], avgMs: times.reduce((a, b) => a + b, 0) / times.length,
        p95Ms: times[Math.ceil(times.length * 0.95) - 1], maxMs: times.at(-1), withinOneSecond: passed
    });

    const subset = clients.slice(0, 10);
    for (const c of subset) {
        c.paused = true;
        c.ws.close();
    }
    await until(() => subset.every(c => c.ws.readyState === WebSocket.CLOSED));
    const target = Math.max(...subset.map(c => c.last)) + 3;
    await until(() => clients.slice(10).every(c => c.last >= target));
    const missed = subset.reduce((total, c) => total + target - c.last, 0);
    subset.forEach(connect);
    await until(() => clients.every(c => c.last >= target + 1));
    console.log(`10 reconnected clients recovered ${missed} missed receipts and continued in order`);
    if (!passed) throw new Error("Latency outside 0–1000 ms. Check server and client clocks.");
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
} finally {
    for (const client of clients) {
        client.paused = true;
        client.ws.terminate();
    }
}
