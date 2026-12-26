import { existsSync } from "node:fs";
import { join } from "node:path";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import Budget from "./models/CommentaryBudget.js";
import Ball from "./models/Ball.js";
import { initializeDemo, deliver, matchEvents } from "./simulator/demo.js";
import { moderate } from "./services/moderation.js";
import { answerQuestion, refusal } from "./services/answer.js";
import { generateBatch, deliveryLines } from "./services/commentary.js";
import { startCommentary } from "./services/commentaryWorker.js";
import { nextPacificDay } from "./services/providerHttp.js";
import { describeProviders, failureReason } from "./services/aiProvider.js";

const fetchMock = vi.fn();
const safe = { allowed: true, reason: "safe" };
const blocked = { allowed: false, reason: "blocked" };
const ball = { batsman: "Falcons 1", batterRuns: 0, isLegal: true, extraType: null, isWicket: false, extras: 0 };
const line = deliveryLines(ball)[0];
const groq = (value, finish_reason = "stop", headers) => Response.json({
    choices: [{ finish_reason, message: { content: typeof value === "string" ? value : JSON.stringify(value) } }],
    usage: { total_tokens: 210 }
}, { headers });
const gemini = value => Response.json({ candidates: [{ finishReason: "STOP",
    content: { parts: [{ text: JSON.stringify(value) }] } }] });
const outage = (status, message = "", delay) => Response.json({ error: { message } },
    { status, headers: delay ? { "retry-after": delay } : undefined });
let db, stop;

beforeAll(async () => {
    const path = join(process.env.ProgramFiles ?? "", "MongoDB", "Server", "8.3", "bin", "mongod.exe");
    db = await MongoMemoryServer.create({ binary: existsSync(path) ? { systemBinary: path } : {} });
    await mongoose.connect(db.getUri());
    await initializeDemo();
}, 120000);

beforeEach(async () => {
    await Budget.deleteMany({});
    await Ball.deleteMany({});
    vi.stubGlobal("fetch", fetchMock.mockReset());
    for (const [name, value] of Object.entries({
        AI_PROVIDER: "groq", AI_FALLBACK_PROVIDER: "gemini", AI_MODERATION_PROVIDER: "",
        AI_COMMENTARY_PROVIDER: "", AI_ASK_PROVIDER: "", GROQ_API_KEY: "mock", GEMINI_API_KEY: "mock",
        GROQ_MODERATION_MODEL: "", GROQ_ASK_MODEL: "", GROQ_COMMENTARY_MODEL: "",
        GEMINI_MODEL: "gemini-4-hydrogen", GROQ_MODEL: "", GROQ_TIMEOUT_MS: "1000",
        GROQ_RPM: "500", GROQ_TPM: "500000", GROQ_DAILY_REQUESTS: "100", GROQ_DAILY_TOKENS: "200000",
        AI_MODERATION_RESERVE: "5", AI_ASK_RESERVE: "10", COMMENTARY_DAILY_REQUESTS: "5"
    })) vi.stubEnv(name, value);
});

afterEach(async () => {
    await stop?.();
    stop = undefined;
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
});
afterAll(async () => {
    await mongoose.disconnect();
    await db?.stop();
});

test("Groq strict schema, separate user data and measured accounting", async () => {
    fetchMock.mockResolvedValueOnce(groq(safe));
    expect(await moderate("Kya shot tha!")).toBe(true);
    const [url, request] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(request.headers.Authorization).toBe("Bearer mock");
    const body = JSON.parse(request.body);
    expect(body).toMatchObject({ model: "openai/gpt-oss-20b",
        response_format: { type: "json_schema", json_schema: { strict: true, name: "moderation" } } });
    expect(body.temperature).toBe(0);
    expect(JSON.parse(body.messages[1].content)).toEqual({ text: "Kya shot tha!" });
    expect(await Budget.findOne({})).toMatchObject({ requests: 1, tokens: 210 });
});

test("legacy Gemini-only variables still work", async () => {
    vi.stubEnv("AI_PROVIDER", undefined);
    vi.stubEnv("AI_FALLBACK_PROVIDER", undefined);
    vi.stubEnv("GROQ_API_KEY", undefined);
    fetchMock.mockResolvedValueOnce(gemini(safe));
    expect(await moderate("Hi")).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toContain("gemini-4-hydrogen:generateContent");
});

test("per-feature provider allocation and configurable Groq JSON mode", async () => {
    process.env.AI_ASK_PROVIDER = "gemini";
    process.env.GROQ_MODEL = "test/model";
    fetchMock.mockResolvedValueOnce(gemini({ fact: "unsupported" })).mockResolvedValueOnce(groq(safe));
    expect(await answerQuestion("score?", { score: "12/1" })).toBe(refusal);
    expect(await moderate("Hi")).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toContain("googleapis.com");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).response_format.type).toBe("json_object");
});

test.each([["AI_PROVIDER", "other"], ["GROQ_TIMEOUT_MS", "-1"], ["GROQ_MODEL", "bad model"]])(
    "invalid %s cannot send credentials elsewhere", async (name, value) => {
        process.env[name] = value;
        await expect(moderate("hi")).rejects.toThrow();
        expect(fetchMock).not.toHaveBeenCalled();
    });

test.each(["invalid JSON", null, { ...safe, allowed: "true" }, { ...safe, reason: "blocked" },
    { ...safe, extra: true }])("invalid decision %j fails closed without switching", async value => {
    fetchMock.mockResolvedValueOnce(groq(value)).mockResolvedValueOnce(gemini(safe));
    await expect(moderate("hi")).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("truncation cannot become an approval", async () => {
    fetchMock.mockResolvedValueOnce(groq(safe, "length"));
    await expect(moderate("hi")).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("valid rejection and explicit Gemini safety block are terminal", async () => {
    fetchMock.mockResolvedValueOnce(groq(blocked)).mockResolvedValueOnce(Response.json({
        promptFeedback: { blockReason: "SAFETY" }
    }));
    expect(await moderate("one")).toBe(false);
    process.env.AI_PROVIDER = "gemini";
    process.env.AI_FALLBACK_PROVIDER = "groq";
    expect(await moderate("two")).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
});

test.each([401, 403, 400])("permanent HTTP %i doesn't trigger fallback", async status => {
    fetchMock.mockResolvedValueOnce(outage(status));
    await expect(moderate("one")).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("timeout on the primary switches once and preserves a secondary rejection", async () => {
    process.env.GROQ_TIMEOUT_MS = "20";
    fetchMock.mockImplementationOnce((url, { signal }) => new Promise((resolve, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason)))).mockResolvedValueOnce(gemini(blocked));
    expect(await moderate("hi")).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("two outages stop without recursion and a duplicate provider is never retried", async () => {
    fetchMock.mockImplementation(async () => outage(503));
    await expect(moderate("hi")).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    process.env.AI_FALLBACK_PROVIDER = "groq";
    await expect(moderate("hi")).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(await answerQuestion("score?", { score: "8/0" })).toBe("8/0");
});

test.each([429, 503])("temporary HTTP %i honors Retry-After across features", async status => {
    const now = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    fetchMock.mockResolvedValueOnce(outage(status, "please wait", "90"))
        .mockResolvedValueOnce(gemini(safe)).mockResolvedValueOnce(gemini({ fact: "unsupported" }))
        .mockResolvedValueOnce(groq(blocked));
    expect(await moderate("one")).toBe(true);
    vi.setSystemTime(now + 89999);
    expect(await answerQuestion("score?", { score: "0/0" })).toBe(refusal);
    vi.setSystemTime(now + 90000);
    expect(await moderate("two")).toBe(false);
    expect(fetchMock.mock.calls.map(([url]) => new URL(url).hostname.split(".")[0]))
        .toEqual(["api", "generativelanguage", "generativelanguage", "api"]);
});

test("Groq daily quota without a reset hint stops further calls for a day", async () => {
    process.env.AI_FALLBACK_PROVIDER = "";
    fetchMock.mockResolvedValueOnce(outage(429, "Limit reached for tokens per day (TPD)"));
    const now = Date.now();
    await expect(moderate("one")).rejects.toMatchObject({ daily: true, status: 429 });
    await expect(moderate("two")).rejects.toMatchObject({ daily: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(+(await Budget.findOne({ daily: true })).blockedUntil).toBeGreaterThanOrEqual(now + 86400000);
});

test("Gemini daily quota outlasts a short retry hint until Pacific midnight", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const now = Date.parse("2026-12-25T19:00:00Z");
    vi.setSystemTime(now);
    process.env.AI_PROVIDER = "gemini";
    process.env.AI_FALLBACK_PROVIDER = "groq";
    fetchMock.mockResolvedValueOnce(Response.json({ error: { details: [
        { violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] }, { retryDelay: "15s" }
    ] } }, { status: 429 })).mockResolvedValueOnce(groq(safe)).mockResolvedValueOnce(groq(blocked));
    expect(await moderate("one")).toBe(true);
    vi.setSystemTime(now + 900000);
    expect(await moderate("two")).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(+(await Budget.findOne({ daily: true })).blockedUntil).toBe(nextPacificDay(now));
    expect(nextPacificDay(now)).toBe(Date.parse("2026-12-26T08:00:00Z"));
    expect(nextPacificDay(Date.parse("2026-07-01T17:00:00Z"))).toBe(Date.parse("2026-07-02T07:00:00Z"));
});

test("remaining organization headroom goes to questions then moderation", async () => {
    process.env.GROQ_MODEL = "openai/gpt-oss-20b"; // One model for everything, so all features share its limit.
    process.env.AI_FALLBACK_PROVIDER = "";
    fetchMock.mockResolvedValueOnce(groq({ lines: [line] }, "stop", { "x-ratelimit-remaining-requests": "6" }))
        .mockResolvedValueOnce(groq({ fact: "unsupported" })).mockResolvedValueOnce(groq(safe));
    expect((await generateBatch([ball])).provider).toBe("groq");
    await expect(generateBatch([ball])).rejects.toMatchObject({ daily: true });
    expect(await answerQuestion("score?", { score: "12/0" })).toBe(refusal);
    expect(await answerQuestion("score?", { score: "12/0" })).toBe("12/0");
    expect(await moderate("Hi")).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
});

test("concurrent commentary cannot claim the final reserved daily requests", async () => {
    process.env.GROQ_MODEL = "openai/gpt-oss-20b";
    process.env.AI_FALLBACK_PROVIDER = "";
    process.env.GROQ_DAILY_REQUESTS = "16";
    fetchMock.mockImplementation(async () => groq({ lines: [line] }));
    const results = await Promise.allSettled([generateBatch([ball]), generateBatch([ball]), generateBatch([ball])]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("minute limits protect moderation and avoid dispatch when token headroom is low", async () => {
    process.env.GROQ_MODEL = "test/minute";
    process.env.GROQ_RPM = "3";
    process.env.GROQ_TPM = "3000"; // Commentary is estimated at 2500, more than the 80% it may use here.
    process.env.AI_FALLBACK_PROVIDER = "";
    fetchMock.mockResolvedValueOnce(groq({ fact: "unsupported" })).mockResolvedValueOnce(groq({ fact: "unsupported" }))
        .mockResolvedValueOnce(groq(safe));
    await expect(generateBatch([ball])).rejects.toMatchObject({ status: 429, daily: false });
    for (let i = 0; i < 2; i++) expect(await answerQuestion("score?", { score: "6/0" })).toBe(refusal);
    expect(await answerQuestion("score?", { score: "6/0" })).toBe("6/0");
    expect(await moderate("ok")).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
});

test("invalid fact and extra fields cannot change the grounded result", async () => {
    fetchMock.mockResolvedValueOnce(groq({ fact: "999 runs" }))
        .mockResolvedValueOnce(groq({ fact: "unsupported", invented: true }));
    expect(await answerQuestion("score?", { score: "6/0" })).toBe("6/0");
    expect(await answerQuestion("score?", { score: "6/0" })).toBe("6/0");
    expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("compact batches preserve ordering and reject invented names, runs and wrong shapes", async () => {
    const inputs = [ball, { ...ball, batterRuns: 2 }, { ...ball, isWicket: true }];
    fetchMock.mockResolvedValueOnce(groq({ lines: [line, "Two runs for Falcons 1.", "Alice is out!"] }))
        .mockResolvedValueOnce(groq({ lines: [line] }))
        .mockResolvedValueOnce(groq({ lines: [line], other: 123 }));
    expect((await generateBatch(inputs)).lines).toEqual([line, "Two runs for Falcons 1.", null]);
    const data = JSON.parse(JSON.parse(fetchMock.mock.calls[0][1].body).messages[1].content);
    expect(data.deliveries).toEqual([[0, "Falcons 1", 0, "legal"], [1, "Falcons 1", 2, "legal"], [2, "Falcons 1", 0, "wicket"]]);
    expect((await generateBatch(inputs)).lines).toEqual([]);
    expect((await generateBatch([ball])).lines).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
});

test("one persisted update per delivery with actual fallback provider and no false AI labels", async () => {
    const first = await deliver("demo", {});
    await deliver("demo", { batterRuns: 4 });
    const broadcast = vi.fn();
    fetchMock.mockResolvedValueOnce(outage(503)).mockResolvedValueOnce(gemini({ lines: [line, "Fake 44!"] }));
    stop = startCommentary({ broadcast });
    matchEvents.emit("ball", first);
    await vi.waitFor(() => expect(broadcast).toHaveBeenCalledTimes(2));
    await stop();
    const rows = await Ball.find().sort({ seq: 1 }).lean();
    expect(rows[0]).toMatchObject({ commentaryStatus: "generated", commentaryProvider: "gemini",
        commentaryModel: "gemini-4-hydrogen", commentary: line });
    expect(rows[1].commentaryStatus).toBe("fallback");
    expect(rows[1].commentaryProvider).toBeUndefined();
    expect(broadcast.mock.calls[0][1]).toMatchObject({ seq: first.seq, source: "ai", provider: "gemini" });
    expect(broadcast.mock.calls[1][1].provider).toBeUndefined();
    expect(await Budget.findOne({ _id: { $not: /^usage:/ } })).toMatchObject({ requests: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("a secondary provider cannot bypass the final commentary reservation", async () => {
    process.env.COMMENTARY_DAILY_REQUESTS = "1";
    const delivery = await deliver("demo", {});
    fetchMock.mockResolvedValueOnce(outage(503)).mockResolvedValueOnce(gemini({ lines: [line] }));
    const broadcast = vi.fn();
    stop = startCommentary({ broadcast });
    await vi.waitFor(() => expect(broadcast).toHaveBeenCalledTimes(1));
    expect(broadcast.mock.calls[0][1]).toMatchObject({ seq: delivery.seq, source: "fallback" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
});

// Answer a commentary request the way a well-behaved model does: one factual line under each delivery id.
const answerBatch = async (url, { body }) => {
    const { deliveries } = JSON.parse(JSON.parse(body).messages[1].content);
    const rows = deliveries[0].batsman ? deliveries.map((d, id) => [id, d.batsman, d.batterRuns, d.isWicket ? "wicket" : d.extraType || "legal"]) : deliveries;
    return groq({ lines: Object.fromEntries(rows.map(([id, batsman, batterRuns, event]) => [id, deliveryLines({ batsman, batterRuns,
        isWicket: event === "wicket", extraType: ["wide", "noBall"].includes(event) ? event : null })[0]])) });
};
const requested = () => fetchMock.mock.calls.map(([, { body }]) => JSON.parse(JSON.parse(body).messages[1].content).deliveries.length);

test("each Groq model has its own allowance, so commentary cannot use up chat and questions", async () => {
    process.env.AI_FALLBACK_PROVIDER = "";
    process.env.GROQ_DAILY_REQUESTS = "7"; // Questions leave five for chat, so they may use two.
    fetchMock.mockImplementation(answerBatch);
    for (let i = 0; i < 7; i++) expect((await generateBatch([ball])).model).toBe("openai/gpt-oss-120b");
    await expect(generateBatch([ball])).rejects.toMatchObject({ daily: true });
    fetchMock.mockImplementation(async () => groq({ fact: "unsupported" }));
    for (let i = 0; i < 2; i++) expect(await answerQuestion("score?", { score: "1/0" })).toBe(refusal);
    expect(await answerQuestion("score?", { score: "1/0" })).toBe("1/0");
    expect(JSON.parse(fetchMock.mock.lastCall[1].body).model).toBe("openai/gpt-oss-20b");
    expect(fetchMock).toHaveBeenCalledTimes(9);
});

test("only the provider can refuse chat moderation, never our own counters", async () => {
    process.env.AI_FALLBACK_PROVIDER = "";
    Object.assign(process.env, { GROQ_DAILY_REQUESTS: "1", GROQ_DAILY_TOKENS: "1", GROQ_RPM: "1", GROQ_TPM: "1" });
    fetchMock.mockImplementation(async () => groq(blocked));
    for (let i = 0; i < 4; i++) expect(await moderate("abuse")).toBe(false);
    expect((await Budget.findOne({ _id: /^usage:/ })).requests).toBeCloseTo(4, 2);
    // A real limit still stops further calls until the provider says to try again.
    fetchMock.mockImplementation(async () => outage(429, "requests per day (RPD)", "864"));
    for (let i = 0; i < 3; i++) await expect(moderate("abuse")).rejects.toMatchObject({ daily: true });
    expect(fetchMock).toHaveBeenCalledTimes(5);
});

test.each([["no connection", () => { throw new TypeError("fetch failed"); }, 0], ["a wrong key", () => outage(401), 0],
    ["a server error", () => outage(500), 3],
    ["a reply cut off halfway", () => new Response(new ReadableStream({ start: c => c.error(new TypeError("terminated")) })), 3]])("%s is counted only if the provider may have done work", async (name, answer, counted) => {
    process.env.AI_FALLBACK_PROVIDER = "";
    fetchMock.mockImplementation(async () => answer());
    for (let i = 0; i < 3; i++) await expect(moderate("Hi")).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const { requests, tokens } = await Budget.findOne({ _id: /^usage:/ });
    expect(Math.round(requests)).toBe(counted);
    expect(Math.round(tokens / 1000)).toBe(counted);
});

test("a rate limit on the commentary model does not pause chat moderation", async () => {
    process.env.AI_FALLBACK_PROVIDER = "";
    fetchMock.mockResolvedValueOnce(outage(429, "tokens per minute (TPM)", "60")).mockResolvedValueOnce(groq(blocked));
    await expect(generateBatch([ball])).rejects.toMatchObject({ status: 429 });
    await expect(generateBatch([ball])).rejects.toMatchObject({ status: 429 });
    expect(await moderate("abuse")).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("a model can be chosen per feature and GROQ_MODEL still covers the rest", async () => {
    process.env.GROQ_MODEL = "openai/gpt-oss-20b";
    process.env.GROQ_ASK_MODEL = "openai/gpt-oss-120b";
    fetchMock.mockResolvedValueOnce(groq(safe)).mockResolvedValueOnce(groq({ fact: "score" }));
    await moderate("Hi");
    await answerQuestion("score?", { score: "1/0" });
    expect(fetchMock.mock.calls.map(([, { body }]) => JSON.parse(body).model)).toEqual(["openai/gpt-oss-20b", "openai/gpt-oss-120b"]);
});

test("Groq gives its daily allowance back gradually instead of at midnight", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const now = Date.now(), hour = 3600000;
    vi.setSystemTime(now);
    process.env.AI_FALLBACK_PROVIDER = "";
    process.env.GROQ_DAILY_REQUESTS = "2"; // One request comes back every 12 hours.
    fetchMock.mockImplementation(answerBatch);
    const send = () => generateBatch([ball]);
    for (let i = 0; i < 2; i++) expect((await send()).lines).toEqual([line]);
    await expect(send()).rejects.toMatchObject({ daily: true, retryAt: now + 12 * hour });
    vi.setSystemTime(now + 11.9 * hour);
    await expect(send()).rejects.toMatchObject({ daily: true });
    vi.setSystemTime(now + 12 * hour);
    expect((await send()).lines).toEqual([line]);
    await expect(send()).rejects.toMatchObject({ daily: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
});

test("Gemini's daily allowance stays used until midnight Pacific", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const midnight = nextPacificDay(Date.now());
    vi.setSystemTime(midnight + 3600000);
    process.env.AI_PROVIDER = "gemini";
    process.env.AI_FALLBACK_PROVIDER = "";
    process.env.GEMINI_DAILY_REQUESTS = "9"; // Four for questions, five kept for chat.
    fetchMock.mockImplementation(async () => gemini({ fact: "unsupported" }));
    const ask = () => answerQuestion("score?", { score: "1/0" });
    try {
        for (let i = 0; i < 4; i++) expect(await ask()).toBe(refusal);
        const reset = nextPacificDay(Date.now());
        vi.setSystemTime(reset - 60000); // A gradual refill would have freed several by now.
        expect(await ask()).toBe("1/0");
        vi.setSystemTime(reset);
        expect(await ask()).toBe(refusal);
        expect(fetchMock).toHaveBeenCalledTimes(5);
    } finally {
        delete process.env.GEMINI_DAILY_REQUESTS;
    }
});

test("a daily Gemini limit right after midnight is retried soon, not a day later", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const midnight = nextPacificDay(Date.now());
    process.env.AI_PROVIDER = "gemini";
    process.env.AI_FALLBACK_PROVIDER = "";
    fetchMock.mockImplementation(async () => outage(429, "daily quota", "1"));
    vi.setSystemTime(midnight + 500);
    await expect(moderate("Hi")).rejects.toMatchObject({ daily: true, retryAt: midnight + 900500 });
    vi.setSystemTime(midnight + 900500);
    await expect(moderate("Hi")).rejects.toMatchObject({ daily: true, retryAt: nextPacificDay(midnight + 900500) });
});

// The first message is the text of a real 429 from Groq. The others use its documented limit names.
test.each([
    ["tokens per minute (TPM): Limit 8000, Used 7590, Requested 1414. Please try again in 7.53s. Need more tokens? Upgrade to Dev Tier today", false],
    ["requests per minute (RPM): Limit 10, Used 10, Requested 1. Please try again in 6s.", false],
    ["requests per day (RPD): Limit 100, Used 100, Requested 1. Please try again in 14m24s.", true],
    ["tokens per day (TPD): Limit 200000, Used 199900, Requested 900. Please try again in 5m45s.", true]
])("tells a short limit from a used-up day: %s", async (message, daily) => {
    process.env.AI_FALLBACK_PROVIDER = "";
    const now = Date.now();
    fetchMock.mockResolvedValueOnce(outage(429, "Rate limit reached for model on " + message, "8"));
    const error = await moderate("Hi").catch(e => e);
    expect(error).toMatchObject({ status: 429, daily });
    expect(error.retryAt).toBeGreaterThanOrEqual(now + 8000);
    expect(error.retryAt).toBeLessThan(now + 20000);
});

test("the model gets the team, and the score only where a commentator would give it", async () => {
    const scoreboard = { battingTeam: "Falcons", totalRuns: 45, wickets: 3 };
    const inputs = [{ isWicket: true }, { batterRuns: 1 }, { batterRuns: 6 }, { batterRuns: 2, overComplete: true }, { overComplete: true }];
    const written = ["Gone! Falcons 1 departs and Falcons slip to 45/3.", "Falcons 1 grabs a single.", "Falcons 1 smashes six!",
        "Falcons 1 collects a couple. Falcons climb to 45/3.", "Dot ball. Falcons 1 waits."];
    fetchMock.mockResolvedValueOnce(groq({ lines: { ...written } }));
    const { lines } = await generateBatch(inputs.map(input => ({ ...ball, scoreboard, ...input })));
    expect(lines).toEqual(written.with(2, null));
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.temperature).toBeGreaterThan(0);
    expect(JSON.parse(body.messages[1].content).deliveries).toEqual([[0, "Falcons 1", 0, "wicket", "Falcons", "45/3"],
        [1, "Falcons 1", 1, "legal", "Falcons"], [2, "Falcons 1", 6, "legal", "Falcons", "45/3"],
        [3, "Falcons 1", 2, "legal", "Falcons", "45/3"], [4, "Falcons 1", 0, "legal", "Falcons"]]);
});

test("refused lines are logged with the reason only when asked", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    for (const setting of ["false", "true"]) {
        vi.stubEnv("COMMENTARY_LOG_REFUSED", setting);
        fetchMock.mockResolvedValueOnce(groq({ lines: { 0: "Falcons 1 pulls\nit away.", 1: line } }));
        expect((await generateBatch([ball, ball])).lines).toEqual([null, line]);
        expect(log.mock.calls).toEqual(setting === "true"
            ? [["Refused AI line:", '"Falcons 1 pulls it away."', '"@b pulls it away" is not known to be true for this ball']] : []);
    }
});

test("lines belong to their delivery id, whatever order the model writes them in", async () => {
    const inputs = [ball, { ...ball, batsman: "Falcons 2", batterRuns: 6 }, { ...ball, isWicket: true }];
    fetchMock.mockResolvedValueOnce(groq({ lines: { 2: "Wicket! Falcons 1 is out!", 0: "No run for Falcons 1!", 1: "Six for Falcons 2." } }))
        .mockResolvedValueOnce(groq({ lines: { 0: line, 1: "Six for Falcons 1!", 2: "Falcons 1 is out, caught at slip!" } }))
        .mockResolvedValueOnce(groq({ lines: { 0: line, 1: "Six for Falcons 2!" } }));
    expect((await generateBatch(inputs)).lines).toEqual(["No run for Falcons 1!", "Six for Falcons 2.", "Wicket! Falcons 1 is out!"]);
    expect((await generateBatch(inputs)).lines).toEqual([line, null, null]);
    expect((await generateBatch(inputs)).lines).toEqual([]);
    const { schema } = JSON.parse(fetchMock.mock.calls[0][1].body).response_format.json_schema;
    expect(schema.properties.lines).toMatchObject({ required: ["0", "1", "2"], additionalProperties: false });
});

test("unwatched balls cost nothing, then one request covers them when a viewer arrives", async () => {
    vi.stubEnv("COMMENTARY_INTERVAL_MS", "50");
    fetchMock.mockImplementation(answerBatch);
    const broadcast = vi.fn();
    let watching = false;
    stop = startCommentary({ broadcast }, undefined, () => watching);
    const balls = [];
    for (const batterRuns of [1, 4, 0]) balls.push(await deliver("demo", { batterRuns }));
    const status = async () => (await Ball.find({ seq: { $in: balls.map(b => b.seq) } }).lean()).map(b => b.commentaryStatus);
    await vi.waitFor(async () => expect(await status()).toEqual(["fallback", "fallback", "fallback"]), 4000);
    expect(fetchMock).not.toHaveBeenCalled();

    watching = true;
    balls.push(await deliver("demo", { batterRuns: 6 }));
    await vi.waitFor(async () => expect(await status()).toEqual(Array(4).fill("generated")), 4000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const sent = broadcast.mock.calls.map(([, event]) => event).filter(event => event.source === "ai").map(event => event.seq);
    for (const { seq } of balls) expect(sent.filter(s => s === seq)).toHaveLength(1);
});

test("template lines that have left the page are not sent to the model", async () => {
    vi.stubEnv("COMMENTARY_INTERVAL_MS", "50");
    fetchMock.mockImplementation(answerBatch);
    const [old, recent, fresh] = [await deliver("demo", {}), await deliver("demo", {}), await deliver("demo", {})];
    await Ball.updateMany({ seq: { $in: [old.seq, recent.seq] } }, { commentaryStatus: "fallback" });
    await Ball.updateOne({ seq: old.seq }, { seq: fresh.seq - 60 }); // The page shows 60 balls, so this one is just off it.
    stop = startCommentary({ broadcast: vi.fn() });
    const status = async seq => (await Ball.findOne({ seq }).lean()).commentaryStatus;
    await vi.waitFor(async () => expect(await status(recent.seq)).toBe("generated"), 4000);
    expect(await status(fresh.seq - 60)).toBe("fallback");
    expect(requested()).toEqual([2]);
});

test("a longer collection window still fits in one request with no template lines", async () => {
    fetchMock.mockImplementation(answerBatch);
    const balls = [];
    for (let i = 0; i < 28; i++) balls.push(await deliver("demo", { batterRuns: i % 5 === 4 ? 6 : i % 4 }));
    stop = startCommentary({ broadcast: vi.fn() });
    await vi.waitFor(async () => expect(await Ball.countDocuments({ seq: { $gte: balls[0].seq }, commentaryStatus: "generated" })).toBe(28), 4000);
    expect(requested()).toHaveLength(1);
    expect(requested()[0]).toBeLessThanOrEqual(30);
});

test.each([["", 1], ["0", 0], ["none", 0]])("COMMENTARY_DAILY_REQUESTS=%j allows %i requests here", async (value, count) => {
    process.env.COMMENTARY_DAILY_REQUESTS = value;
    fetchMock.mockImplementation(answerBatch);
    const { seq } = await deliver("demo", {});
    const broadcast = vi.fn();
    stop = startCommentary({ broadcast });
    await vi.waitFor(() => expect(broadcast.mock.calls.some(([, event]) => event.seq === seq)).toBe(true), 4000);
    expect(fetchMock).toHaveBeenCalledTimes(count);
});

test("logs show the HTTP status of a rejected key and the startup summary never shows a key", async () => {
    vi.stubEnv("GROQ_API_KEY", "secret-groq-key");
    vi.stubEnv("GEMINI_API_KEY", "secret-gemini-key");
    fetchMock.mockResolvedValueOnce(outage(401, "Invalid API Key secret-groq-key"));
    const error = await moderate("private text").catch(e => e);
    expect(failureReason(error)).toBe("HTTP 401");
    expect(error.message).not.toMatch(/secret|private/);
    expect(describeProviders()).toBe("AI moderation: groq openai/gpt-oss-20b, then gemini gemini-4-hydrogen\n" +
        "AI ask: groq openai/gpt-oss-20b, then gemini gemini-4-hydrogen\nAI commentary: groq openai/gpt-oss-120b, then gemini gemini-4-hydrogen");
    process.env.AI_PROVIDER = "secret-pasted-in-the-wrong-place";
    expect(describeProviders()).toContain("AI moderation: off. Check the provider name, model, timeout and key in .env.");
    expect(describeProviders()).not.toContain("secret");
});

test("a burst of questions stops at our own limit and never spends chat's backup provider", async () => {
    process.env.GROQ_RPM = "4"; // Questions leave one request a minute for chat.
    process.env.GROQ_MODEL = "test/burst";
    fetchMock.mockImplementation(async url => String(url).includes("groq") ? groq({ fact: "score" }) : gemini({ fact: "score" }));
    for (let i = 0; i < 10; i++) expect(await answerQuestion("score?", { score: "5/0" })).toBe("5/0");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls.every(([url]) => url.includes("groq"))).toBe(true);
    fetchMock.mockImplementation(async () => groq(blocked));
    expect(await moderate("abuse")).toBe(false);
});

test.each([["GEMINI_TIMEOUT_MS", "10s"], ["GEMINI_MODEL", "models/gemini"], ["AI_FALLBACK_PROVIDER", "typo"]])(
    "an invalid %s on the backup leaves the primary working", async (name, value) => {
        vi.stubEnv(name, value); // Undone after the test, even when it fails.
        fetchMock.mockResolvedValueOnce(groq(safe)).mockResolvedValueOnce(outage(503));
        expect(await moderate("Hi")).toBe(true);
        await expect(moderate("Hi")).rejects.toMatchObject({ status: 503 });
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(describeProviders()).toContain("AI moderation: groq openai/gpt-oss-20b, then backup skipped");
    });

test("a broken setting for one feature does not affect another", async () => {
    process.env.GROQ_MODERATION_MODEL = "not a model";
    fetchMock.mockImplementation(answerBatch);
    expect((await generateBatch([ball])).provider).toBe("groq");
    await expect(moderate("Hi")).rejects.toThrow("invalid model name");
});

test("a feature moved to the backup provider uses the main provider as its own backup", async () => {
    process.env.AI_MODERATION_PROVIDER = "gemini";
    fetchMock.mockResolvedValueOnce(outage(503)).mockResolvedValueOnce(groq(blocked));
    expect(await moderate("abuse")).toBe(false);
    expect(fetchMock.mock.calls.map(([url]) => url.includes("groq"))).toEqual([false, true]);
});

test.each([["SAFETY", false], ["PROHIBITED_CONTENT", false], ["BLOCKLIST", false], ["OTHER", "unavailable"]])(
    "Gemini blocking the message for %s gives %s", async (blockReason, expected) => {
        process.env.AI_PROVIDER = "gemini";
        fetchMock.mockResolvedValueOnce(Response.json({ promptFeedback: { blockReason } }));
        const result = await moderate("text").catch(() => "unavailable");
        expect(result).toBe(expected);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

test("failure reasons name the cause without quoting the provider's reply", async () => {
    process.env.AI_FALLBACK_PROVIDER = "";
    const reasons = [];
    for (const answer of [() => groq(safe, "length"), () => groq("private { text"), () => outage(503, "private"), () => outage(429, "tokens per day (TPD) private", "60")]) {
        fetchMock.mockImplementationOnce(async () => answer());
        reasons.push(failureReason(await moderate("private").catch(e => e)));
    }
    expect(reasons).toEqual(["reply was cut off", "reply is not valid JSON", "HTTP 503", "HTTP 429, daily allowance used up"]);
    expect(failureReason(new Error("private"))).toBe("unexpected error");
});
