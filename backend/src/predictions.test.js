import http from "node:http";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import request from "supertest";
import { WebSocket } from "ws";
import { beforeAll, afterAll, expect, test, vi } from "vitest";
import app from "./app.js";
import User from "./models/User.js";
import Match from "./models/Match.js";
import Ball from "./models/Ball.js";
import Prediction from "./models/Prediction.js";
import { demoMatch } from "./engine/cricket.js";
import { initializeDemo, deliver } from "./simulator/demo.js";
import { attachHub } from "./websocket/hub.js";
import { settlePending, startSettlement } from "./services/settlement.js";

let database, fan, hub, server, stop;
const url = id => "/api/matches/" + id + "/predictions";
const board = id => request(app).get("/api/matches/" + id + "/leaderboard");
const status = id => request(app).get(url(id)).set("Authorization", "Bearer " + fan.token);
const history = (id, user = fan) => request(app).get(url(id) + "/history")
    .set("Authorization", "Bearer " + user.token);
const submit = (id, fields = {}) => request(app).post(url(id)).set("Authorization", "Bearer " + fan.token)
    .send({ innings: 1, over: 1, bucket: "6-10", ...fields });
const fixture = matchId => Match.create({ ...demoMatch(), matchId });
async function play(id, count, outcome = {}) {
    for (let i = 0; i < count; i++) await deliver(id, outcome);
}

beforeAll(async () => {
    vi.stubEnv("JWT_SECRET", randomBytes(32).toString("hex"));
    const binary = join(process.env.ProgramFiles ?? "", "MongoDB", "Server", "8.3", "bin", "mongod.exe");
    if (process.env.ProgramFiles && !process.env.MONGOMS_SYSTEM_BINARY && existsSync(binary)) {
        vi.stubEnv("MONGOMS_SYSTEM_BINARY", binary);
    }
    database = await MongoMemoryServer.create();
    await mongoose.connect(database.getUri());
    await initializeDemo();
    server = http.createServer(app);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    hub = attachHub(server);
    stop = await startSettlement(hub);
    const response = await request(app).post("/api/auth/signup")
        .send({ name: "Amit", email: "amit@example.com", password: "Example123" }).expect(201);
    fan = response.body;
}, 120000);

afterAll(async () => {
    await stop?.();
    await hub?.close();
    server?.close();
    await mongoose.disconnect();
    await database?.stop();
    vi.unstubAllEnvs();
});

test("fan only, valid input and known match required", async () => {
    await request(app).post(url("demo")).expect(401);
    await User.updateOne({ _id: fan.user._id }, { role: "admin" });
    try {
        await submit("demo").expect(403);
    } finally {
        await User.updateOne({ _id: fan.user._id }, { role: "fan" });
    }
    for (const fields of [{ innings: 0 }, { innings: "1" }, { over: 21 }, { over: 0 }, { over: 1.5 }, { bucket: "5" }]) {
        await submit("demo", fields).expect(400);
    }
    await submit("unknown").expect(404);
    await board("unknown").expect(404);
    await submit("demo", { innings: 2 }).expect(409);
    await submit("demo", { over: 2 }).expect(409);
});

test("prediction history requires a fan, a known match, and a bounded limit", async () => {
    await request(app).get(url("demo") + "/history").expect(401);
    await request(app).get(url("demo") + "/history").set("Authorization", "Bearer invalid").expect(401);
    await User.updateOne({ _id: fan.user._id }, { role: "admin" });
    try {
        await history("demo").expect(403);
    } finally {
        await User.updateOne({ _id: fan.user._id }, { role: "fan" });
    }
    await history("missing").expect(404);
    await history("demo").expect(200, { predictions: [] });
    for (const query of ["0", "-1", "101", "1.5", "abc", "", "1e2", "9999999999999999999999999999"]) {
        await history("demo").query({ limit: query }).expect(400);
    }
    await history("demo").query("limit=1&limit=2").expect(400);
});

test("prediction history is private, newest first, and limited to at most 100", async () => {
    await fixture("fan-history");
    await fixture("fan-history-other");
    const other = (await request(app).post("/api/auth/signup").send({
        name: "Another", email: "another-history@example.com", password: "Example123"
    }).expect(201)).body;
    const older = new Date("2025-01-01T00:00:00.000Z");
    const newer = new Date("2025-01-02T00:00:00.000Z");
    const make = (userId, matchId, matchCycle, createdAt, status = "pending") => ({
        userId, matchId, matchCycle, innings: 1, over: 1, bucket: "6-10", createdAt, status
    });
    const rows = await Prediction.insertMany([
        make(fan.user._id, "fan-history", 1, older, "scored"),
        make(fan.user._id, "fan-history", 2, newer, "void"),
        make(fan.user._id, "fan-history", 3, newer),
        make(other.user._id, "fan-history", 1, newer),
        make(fan.user._id, "fan-history-other", 1, newer)
    ]);
    const expected = [rows[2], rows[1], rows[0]].map(row => String(row._id));
    const response = await history("fan-history").expect(200);
    const spoof = await history("fan-history").query({ userId: other.user._id, matchCycle: 1 }).expect(200);
    expect(spoof.body).toEqual(response.body);
    expect(response.body.predictions.map(row => row.matchCycle)).toEqual([3, 2, 1]);
    for (const row of response.body.predictions) {
        expect(row).not.toHaveProperty("email");
        expect(row).not.toHaveProperty("password");
    }
    expect(response.body.predictions.map(row => row._id)).toEqual(expected);
    expect(response.body.predictions.map(row => row.status)).toEqual(["pending", "void", "scored"]);
    expect(response.body.predictions.every(row => row.userId === fan.user._id && row.matchId === "fan-history")).toBe(true);
    expect((await history("fan-history").query({ limit: 2 }).expect(200)).body.predictions.map(row => row._id))
        .toEqual(expected.slice(0, 2));
    expect((await history("fan-history", other).expect(200)).body.predictions.map(row => row._id))
        .toEqual([String(rows[3]._id)]);

    await Prediction.insertMany(Array.from({ length: 102 }, (_, i) =>
        make(fan.user._id, "fan-history", i + 4, new Date(older.getTime() - i * 1000))));
    expect((await history("fan-history").expect(200)).body.predictions).toHaveLength(20);
    expect((await history("fan-history").query({ limit: 100 }).expect(200)).body.predictions).toHaveLength(100);
});

test("one immutable fan prediction, server identity, empty rankings while pending", async () => {
    await fixture("unique");
    const results = await Promise.all([1, 2].map(() => submit("unique", { userId: "bad", matchCycle: 9, points: 99 })));
    expect(results.map(r => r.status).sort()).toEqual([201, 409]);
    const prediction = results.find(r => r.status === 201).body.prediction;
    expect(prediction).toMatchObject({ userId: fan.user._id, matchCycle: 1, points: 0, status: "pending" });
    await submit("unique", { bucket: "11+" }).expect(409);
    expect((await status("unique")).body).toMatchObject({ open: false, prediction });
    await board("unique").expect(200, { leaderboard: [] });
});

test.each([null, "wide", "noBall"])("first delivery %s locks the over", async extraType => {
    const id = "first-" + extraType;
    await fixture(id);
    await deliver(id, { extraType });
    await submit(id).expect(409);
    expect((await status(id)).body).toMatchObject({ currentOverLocked: true, target: { over: 2 }, open: true });
    await submit(id, { over: 2 }).expect(201);
    await submit(id, { over: 3 }).expect(409);
});

test("a prediction racing an in-flight first ball waits for the delivery", async () => {
    await fixture("race");
    const entered = Promise.withResolvers();
    const release = Promise.withResolvers();
    const create = Ball.create.bind(Ball);
    const spy = vi.spyOn(Ball, "create").mockImplementationOnce(async row => {
        entered.resolve();
        await release.promise;
        return create(row);
    });
    try {
        const first = deliver("race", { extraType: "wide" });
        await entered.promise;
        const pending = submit("race").then(response => response.status);
        await new Promise(resolve => setTimeout(resolve, 50));
        release.resolve();
        await first;
        expect(await pending).toBe(409);
        expect(await Prediction.countDocuments({ matchId: "race" })).toBe(0);
    } finally {
        release.resolve();
        spy.mockRestore();
    }
});

test("automatic settlement includes extras and emits only to the correct group", async () => {
    await fixture("live");
    const feed = id => new WebSocket("ws://127.0.0.1:" + server.address().port + "/ws?matchId=" + id);
    const ws = feed("live");
    const other = feed("demo");
    const messages = [], unrelated = [];
    ws.on("message", raw => messages.push(JSON.parse(raw)));
    other.on("message", raw => unrelated.push(JSON.parse(raw)));
    await Promise.all([once(ws, "open"), once(other, "open")]);
    try {
        await submit("live").expect(201);
        await deliver("live", { extraType: "wide" });
        await deliver("live", { extraType: "noBall", batterRuns: 4 });
        await play("live", 6);
        await vi.waitFor(() => expect(messages.at(-1)?.type).toBe("leaderboard"));
        expect(messages.slice(0, 8).map(m => m.seq)).toEqual([1,2,3,4,5,6,7,8]);
        const expected = [{ rank: 1, userId: fan.user._id, name: "Amit", totalPoints: 10,
            totalScoredPredictions: 1, correctPredictions: 1 }];
        expect(messages.at(-1)).toEqual({ matchId: "live", type: "leaderboard", leaderboard: expected });
        expect(unrelated).toEqual([]);
        await submit("live").expect(409);
        const stored = await Prediction.findOne({ matchId: "live" });
        expect(stored).toMatchObject({ actualRuns: 6, points: 10, status: "scored" });
        expect(stored.scoredAt).toBeInstanceOf(Date);
        await Promise.all([settlePending("live"), settlePending("live")]);
        await board("live").expect(200, { leaderboard: expected });
    } finally {
        ws.close();
        other.close();
    }
});

test("restarting settlement recovers a completed over", async () => {
    await fixture("restart");
    await stop();
    try {
        await submit("restart").expect(201);
        await play("restart", 6);
        expect((await Prediction.findOne({ matchId: "restart" })).status).toBe("pending");
    } finally {
        stop = await startSettlement(hub);
    }
    expect(await Prediction.findOne({ matchId: "restart" })).toMatchObject({ points: 3, status: "scored" });
});

test("all out, unplayed overs, early chase, and a new cycle", async () => {
    await fixture("loop");
    await submit("loop").expect(201);
    await play("loop", 6, { isWicket: true });
    await submit("loop", { over: 2 }).expect(201);
    await deliver("loop", { isWicket: true });
    await submit("loop", { over: 3 }).expect(201);
    await play("loop", 3, { isWicket: true });
    await submit("loop", { innings: 2 }).expect(201);
    await deliver("loop", { extraType: "wide" });
    const next = await submit("loop").expect(201);
    expect(next.body.prediction.matchCycle).toBe(2);
    await vi.waitFor(async () => expect(await Prediction.countDocuments({ matchId: "loop", status: "void" })).toBe(3));
    await play("loop", 6, { batterRuns: 1 });
    await vi.waitFor(async () => expect((await board("loop")).body.leaderboard[0])
        .toMatchObject({ totalPoints: 13, totalScoredPredictions: 2, correctPredictions: 1 }));
});

test("over 20 opens the following innings opener before transition", async () => {
    const match = demoMatch();
    match.scoreboard.legalBalls = 114;
    await Match.create({ ...match, matchId: "opener" });
    await deliver("opener", {});
    await submit("opener", { innings: 2 }).expect(201);
    await play("opener", 5);
    expect((await status("opener")).body).toMatchObject({ innings: 2, open: false, prediction: { over: 1 } });
});

test("ties use exact hits then ascending user id", async () => {
    await fixture("ties");
    const ids = Array.from({ length: 4 }, () => new mongoose.Types.ObjectId());
    const scores = [Array(10).fill(3), [10,10,10], [10,10,10], [10,10,10,3]];
    await Prediction.insertMany(scores.flatMap((list, i) => list.map((points, j) => ({
        userId: ids[i], matchId: "ties", innings: 1, over: j + 1, matchCycle: 1,
        status: "scored", points, bucket: "0-5"
    }))));
    const rows = (await board("ties")).body.leaderboard;
    expect(rows.map(r => r.userId)).toEqual([3,1,2,0].map(i => String(ids[i])));
});
