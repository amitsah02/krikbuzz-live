import http from "node:http";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { join } from "node:path";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { WebSocket } from "ws";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import app from "../app.js";
import Ball from "../models/Ball.js";
import Match from "../models/Match.js";
import { demoMatch } from "../engine/cricket.js";
import { initializeDemo, deliver, matchEvents } from "../simulator/demo.js";
import { attachHub } from "./hub.js";

let database, server, hub, origin;
beforeAll(async () => {
    const binary = join(process.env.ProgramFiles ?? "", "MongoDB", "Server", "8.3", "bin", "mongod.exe");
    if (process.env.ProgramFiles && !process.env.MONGOMS_SYSTEM_BINARY && existsSync(binary)) {
        vi.stubEnv("MONGOMS_SYSTEM_BINARY", binary);
    }
    database = await MongoMemoryServer.create();
    await mongoose.connect(database.getUri());
    await initializeDemo();
    for (const matchId of ["other", "race", "cycle", "history"]) {
        await Match.create({ ...demoMatch(), matchId });
    }
}, 120000);

beforeEach(() => {
    server = http.createServer(app);
    server.listen(0, "127.0.0.1");
    return once(server, "listening").then(() => {
        origin = "ws://127.0.0.1:" + server.address().port;
        vi.stubEnv("WS_HEARTBEAT_MS", "150");
        vi.stubEnv("WS_REPLAY_BATCH", "3");
        hub = attachHub(server);
    });
});

afterEach(async () => {
    vi.restoreAllMocks();
    await hub.close();
    await new Promise(resolve => server.close(resolve));
    expect(matchEvents.listenerCount("ball")).toBe(0);
});

afterAll(async () => {
    await mongoose.disconnect();
    await database?.stop();
    vi.unstubAllEnvs();
});

async function connect(id, since = 0, options = {}) {
    const ws = new WebSocket(origin + "/ws?matchId=" + id + "&since=" + since, options);
    const messages = [];
    ws.on("message", data => messages.push(JSON.parse(data)));
    await once(ws, "open");
    return { ws, messages };
}

test.each([
    ["/bad?matchId=demo", 404], ["/ws", 400], ["/ws?matchId=unknown", 404],
    ["/ws?matchId=demo&since=-1", 400], ["/ws?matchId=demo&since=1.2", 400],
    ["/ws?matchId=demo&since=9007199254740992", 400], ["/ws?matchId=demo&since=0&since=1", 400]
])("rejects %s", async (path, code) => {
    const ws = new WebSocket(origin + path);
    const [error] = await once(ws, "error");
    expect(error.message).toContain(String(code));
});

test("one listener fans out persisted balls and isolates groups and non-ball messages", async () => {
    const [a, b, other] = await Promise.all([connect("demo"), connect("demo"), connect("other")]);
    expect(matchEvents.listenerCount("ball")).toBe(1);
    hub.broadcast("demo", { type: "test", seq: 100 });
    await deliver("demo", { batterRuns: 4 });
    await deliver("other", {});
    await vi.waitFor(() => expect(other.messages).toHaveLength(1));
    await vi.waitFor(() => expect(b.messages).toHaveLength(2));
    expect(a.messages).toEqual(b.messages);
    expect(a.messages[1]).toMatchObject({ type: "ball", matchId: "demo", seq: 1, scoreboard: { totalRuns: 4 } });
    expect(other.messages[0].matchId).toBe("other");
    for (const { ws } of [a, b, other]) ws.close();
    await vi.waitFor(() => expect(hub.groupCount).toBe(0));
});

test("reconnect replays multiple batches in order then receives live balls", async () => {
    await deliver("history", {});
    const first = new WebSocket(origin + "/ws?matchId=history");
    const [raw] = await once(first, "message");
    const last = JSON.parse(raw).seq;
    first.close();
    await once(first, "close");
    for (let i = 0; i < 7; i++) await deliver("history", {});
    const { messages } = await connect("history", last);
    await vi.waitFor(() => expect(messages).toHaveLength(7));
    await deliver("history", {});
    await vi.waitFor(() => expect(messages.map(m => m.seq)).toEqual([2, 3, 4, 5, 6, 7, 8, 9]));
    expect(Object.keys(messages[0]).sort()).toEqual(Object.keys(messages.at(-1)).sort());
});

test("live events during replay overlap the query and arrive after its snapshot", async () => {
    await deliver("race", {});
    const started = Promise.withResolvers();
    const read = Promise.withResolvers();
    const snapshot = Promise.withResolvers();
    const release = Promise.withResolvers();
    const find = Ball.find.bind(Ball);
    vi.spyOn(Ball, "find").mockImplementationOnce((...args) => {
        const query = find(...args);
        const lean = query.lean.bind(query);
        query.lean = async () => {
            started.resolve();
            await read.promise;
            const rows = await lean();
            snapshot.resolve();
            await release.promise;
            return rows;
        };
        return query;
    });
    const { messages } = await connect("race");
    await started.promise;
    await deliver("race", {});
    read.resolve();
    await snapshot.promise;
    await deliver("race", {});
    await deliver("race", {});
    expect(messages).toEqual([]);
    release.resolve();
    await vi.waitFor(() => expect(messages).toHaveLength(4));
    await deliver("race", {});
    await vi.waitFor(() => expect(messages.map(m => m.seq)).toEqual([1, 2, 3, 4, 5]));
});

test("replay crosses innings and cycle boundaries", async () => {
    for (let i = 0; i < 10; i++) await deliver("cycle", { isWicket: true });
    await deliver("cycle", { batterRuns: 1 });
    await deliver("cycle", {});
    const { messages } = await connect("cycle", 9);
    await vi.waitFor(() => expect(messages.map(m => [m.seq, m.matchCycle, m.innings]))
        .toEqual([[10, 1, 1], [11, 1, 2], [12, 2, 1]]));
});

test("heartbeat removes unresponsive peers and shutdown closes responsive peers", async () => {
    const dead = await connect("demo", 0, { autoPong: false });
    const live = await connect("other");
    await once(dead.ws, "close");
    await vi.waitFor(() => expect(hub.groupCount).toBe(1));
    const closed = once(live.ws, "close");
    await hub.close();
    expect((await closed)[0]).toBe(1001);
    expect(hub.groupCount).toBe(0);
});

test("malformed input is rejected on the read-only feed", async () => {
    const { ws } = await connect("demo");
    ws.send("{");
    expect((await once(ws, "close"))[0]).toBe(1008);
});

test("oversized outgoing message triggers reconnect instead of silent loss", async () => {
    const { ws } = await connect("demo");
    hub.broadcast("demo", { type: "test", data: "a".repeat(1048576) });
    expect((await once(ws, "close"))[0]).toBe(1013);
});

test("hasViewers follows the open sockets of each match", async () => {
    expect(hub.hasViewers("demo")).toBe(false);
    const { ws } = await connect("demo");
    expect(hub.hasViewers("demo")).toBe(true);
    expect(hub.hasViewers("other")).toBe(false);
    ws.close();
    await vi.waitFor(() => expect(hub.hasViewers("demo")).toBe(false));
});
