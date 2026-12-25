import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import app from "./app.js";
import Match from "./models/Match.js";
import Ball from "./models/Ball.js";
import User from "./models/User.js";
import { demoMatch } from "./engine/cricket.js";
import { initializeDemo, deliver, matchEvents, startSimulator, stopSimulator } from "./simulator/demo.js";

let database;
beforeAll(async () => {
    vi.stubEnv("JWT_SECRET", randomBytes(32).toString("hex"));
    const binary = join(process.env.ProgramFiles ?? "", "MongoDB", "Server", "8.3", "bin", "mongod.exe");
    if (process.env.ProgramFiles && !process.env.MONGOMS_SYSTEM_BINARY && existsSync(binary)) {
        vi.stubEnv("MONGOMS_SYSTEM_BINARY", binary);
    }
    database = await MongoMemoryServer.create();
    await mongoose.connect(database.getUri());
    await initializeDemo();
}, 120000);

afterAll(async () => {
    await stopSimulator();
    await mongoose.disconnect();
    await database?.stop();
    vi.unstubAllEnvs();
});

async function fixture(matchId) {
    await Match.create({ ...demoMatch(), matchId });
}

test("demo initialization is idempotent and exposed by REST", async () => {
    await initializeDemo();
    const { body } = await request(app).get("/api/matches").expect(200);
    const demos = body.matches.filter(match => match.matchId === "demo");
    expect(demos).toHaveLength(1);
    expect(demos[0].teams[0].players).toHaveLength(11);
    expect(demos[0].scoreboard.status).toBe("live");
});

test("concurrent deliveries persist in order and replay all or since", async () => {
    await fixture("race");
    const results = await Promise.all(Array.from({ length: 12 }, () => deliver("race", { batterRuns: 1 })));
    const seqs = Array.from({ length: 12 }, (_, i) => i + 1);
    expect(results.map(ball => ball.seq)).toEqual(seqs);
    const url = "/api/matches/race/balls";
    const all = await request(app).get(url).expect(200);
    expect(all.body.balls.map(ball => ball.seq)).toEqual(seqs);
    const replay = await request(app).get(url + "?since=9").expect(200);
    expect(replay.body.balls.map(ball => ball.seq)).toEqual([10, 11, 12]);
    await request(app).get(url + "?since=12").expect(200, { balls: [] });
    expect(await Match.findOne({ matchId: "race" })).toMatchObject({ lastSeq: 12, scoreboard: { totalRuns: 12 } });
});

test("restart recovers a ball inserted before a failed scoreboard update", async () => {
    const before = await initializeDemo();
    const listener = vi.fn();
    matchEvents.on("ball", listener);
    const failure = vi.spyOn(Match, "updateOne").mockRejectedValueOnce(new Error("interrupted"));
    try {
        await expect(deliver("demo", { batterRuns: 4 })).rejects.toThrow("interrupted");
        expect(listener).not.toHaveBeenCalled();
        expect(await Ball.countDocuments({ matchId: "demo" })).toBe(before.lastSeq + 1);
    } finally {
        failure.mockRestore();
        matchEvents.off("ball", listener);
    }
    await stopSimulator();
    const resumed = await initializeDemo();
    const ball = await deliver("demo", {});
    expect(ball.seq).toBe(resumed.lastSeq + 1);
    expect(ball.scoreboard.totalRuns).toBe(resumed.scoreboard.totalRuns);
    expect(resumed.lastSeq).toBe(before.lastSeq + 1);
    expect(resumed.scoreboard.totalRuns).toBe(before.scoreboard.totalRuns + 4);
});

test("events and history survive automatic innings and cycle transitions", async () => {
    await fixture("loop");
    const events = [];
    const collect = event => events.push(event.seq);
    matchEvents.on("inningsComplete", collect);
    try {
        for (let i = 0; i < 10; i++) await deliver("loop", { isWicket: true });
        const win = await deliver("loop", { batterRuns: 1 });
        expect(win).toMatchObject({ seq: 11, innings: 2, matchComplete: true });
        expect(await deliver("loop", {})).toMatchObject({ seq: 12, matchCycle: 2, innings: 1 });
        expect(events).toEqual([10, 11]);
        expect(await Ball.countDocuments({ matchId: "loop", matchCycle: 1 })).toBe(11);
    } finally {
        matchEvents.off("inningsComplete", collect);
    }
});

test("one timer shares the manual queue and stops cleanly", async () => {
    const before = await Ball.countDocuments({ matchId: "demo" });
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
        startSimulator(2000);
        startSimulator(2000);
        vi.advanceTimersByTime(2000);
        const manual = deliver("demo", {});
        await stopSimulator();
        expect((await manual).seq).toBe(before + 2);
        expect(vi.getTimerCount()).toBe(0);
    } finally {
        await stopSimulator();
        vi.useRealTimers();
    }
});

test.each(["-1", "1.2", "NaN", "1e3", "", "9007199254740992", "0&since=1"])("invalid since %s", async since => {
    await request(app).get("/api/matches/demo/balls?since=" + since).expect(400);
});

test("unknown match returns 404", async () => {
    await request(app).get("/api/matches/missing/balls").expect(404, { error: "Match not found" });
});

test("simulation requires an admin and persists the returned ball", async () => {
    await fixture("manual");
    const url = "/api/matches/manual/simulate";
    await request(app).post(url).expect(401);
    const { body } = await request(app).post("/api/auth/signup")
        .send({ name: "Fan", email: "fan@example.org", password: "Example123" }).expect(201);
    const post = path => request(app).post(path).set("Authorization", "Bearer " + body.token);
    await post(url).expect(403);
    await User.updateOne({ _id: body.user._id }, { role: "admin" });
    await post("/api/matches/missing/simulate").expect(404);
    const result = await post(url).expect(201);
    const replay = await request(app).get("/api/matches/manual/balls").expect(200);
    expect(replay.body.balls).toEqual([result.body.ball]);
    expect(result.body.ball).toMatchObject({ matchId: "manual", seq: 1 });
});
