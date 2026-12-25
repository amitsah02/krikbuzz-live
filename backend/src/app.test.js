import request from "supertest";
import { test } from "vitest";
import app from "./app.js";

test("GET /api/health returns a healthy status", async () => {
    await request(app)
        .get("/api/health")
        .expect(200, { status: "ok" });
});
