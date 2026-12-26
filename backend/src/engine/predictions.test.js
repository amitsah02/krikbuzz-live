import { test, expect } from "vitest";
import { scorePrediction } from "./predictions.js";

test.each([
    ["0-5", 4, 10], ["0-5", 8, 3], ["0-5", 12, 0],
    ["6-10", 4, 3], ["6-10", 8, 10], ["6-10", 12, 3],
    ["11+", 4, 0], ["11+", 8, 3], ["11+", 12, 10],
    ["0-5", 0, 10], ["0-5", 5, 10], ["6-10", 6, 10],
    ["6-10", 10, 10], ["11+", 11, 10]
])("predict %s for %i runs earns %i", (bucket, runs, points) => {
    expect(scorePrediction(bucket, runs)).toBe(points);
});
