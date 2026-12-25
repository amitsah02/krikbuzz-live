import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import express from "express";
import request from "supertest";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import app from "./app.js";
import User from "./models/User.js";
import { authenticate, authorize } from "./middleware/auth.js";

const secret = randomBytes(32).toString("hex");
const account = { email: " Amit@Example.com ", password: "Example123", name: " Amit " };
const signup = body => request(app).post("/api/auth/signup").send(body);
const login = body => request(app).post("/api/auth/login").send(body);
const protectedApp = express();
protectedApp.get("/admin", authenticate, authorize("admin"), (req, res) => res.json(req.user));
const admin = token => request(protectedApp).get("/admin").set("Authorization", "Bearer " + token);

let database;
beforeAll(async () => {
    vi.stubEnv("JWT_SECRET", secret);
    const localBinary = join(process.env.ProgramFiles ?? "", "MongoDB", "Server", "8.3", "bin", "mongod.exe");
    if (process.env.ProgramFiles && !process.env.MONGOMS_SYSTEM_BINARY && existsSync(localBinary)) {
        vi.stubEnv("MONGOMS_SYSTEM_BINARY", localBinary);
    }
    database = await MongoMemoryServer.create();
    await mongoose.connect(database.getUri());
    await User.init();
}, 120000);

afterAll(async () => {
    await mongoose.disconnect();
    await database?.stop();
    vi.unstubAllEnvs();
});

test("signup ignores admin role, hashes password and returns a usable session", async () => {
    const { body } = await signup({ ...account, role: "admin" }).expect(201);
    const user = await User.findById(body.user._id).select("+password");
    expect(body.user).toEqual({ _id: user.id, name: "Amit", email: "amit@example.com", role: "fan" });
    expect(bcrypt.getRounds(user.password)).toBe(10);
    expect(await bcrypt.compare(account.password, user.password)).toBe(true);
    await admin(body.token).expect(403);

    const result = await login({ email: "AMIT@example.com", password: account.password }).expect(200);
    expect(result.body.user).toEqual(body.user);
    await admin(result.body.token).expect(403);
    await User.updateOne({ _id: user.id }, { role: "admin" });
    await admin(result.body.token).expect(200, { ...body.user, role: "admin" });
    await User.deleteOne({ _id: user.id });
    await admin(result.body.token).expect(401);
});

test("concurrent normalized duplicates produce one conflict", async () => {
    const responses = await Promise.all(["Race@example.com", " race@example.com "].map(
        email => signup({ ...account, email })
    ));
    expect(responses.map(response => response.status).sort()).toEqual([201, 409]);
});

test.each([
    { name: " " }, { name: 123 }, { email: "invalid" }, { email: {} },
    { password: 123 }, { password: "1234567" }, { password: "😀".repeat(19) }
])("rejects invalid signup %j", async fields => {
    await signup({ ...account, ...fields }).expect(400);
});

test("accepts 72 bytes and returns identical errors for wrong password and unknown user", async () => {
    const email = "boundary@example.com";
    await signup({ ...account, email, password: "😀".repeat(18) }).expect(201);
    for (const address of [email, "unknown@example.com"]) {
        await login({ email: address, password: "wrongpass" }).expect(401, { error: "Invalid credentials" });
    }
    await login({ email, password: [] }).expect(400);
});

test("malformed JSON returns a safe error", async () => {
    await request(app).post("/api/auth/signup").type("json").send("{").expect(400, { error: "Invalid request" });
});

test("rejects missing, malformed, incorrectly signed and expired tokens", async () => {
    const user = await User.create({ ...account, email: "admin@example.com", role: "admin" });
    const payload = { sub: user.id };
    await request(protectedApp).get("/admin").expect(401);
    await admin("invalid").expect(401);
    await admin(jwt.sign(payload, randomBytes(32), { expiresIn: "1h" })).expect(401);
    await admin(jwt.sign(payload, secret, { expiresIn: -1 })).expect(401);
});
