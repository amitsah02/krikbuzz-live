import { expect, test } from "vitest";
import { demoMatch, overs, runRate, scoreDelivery } from "./cricket.js";

function play(match, count, delivery = {}) {
    for (let i = 0; i < count; i++) match = scoreDelivery(match, delivery).next;
    return match;
}

test("dot, boundaries and legal-ball run rate", () => {
    let match = play(demoMatch(), 1);
    expect(match.scoreboard).toMatchObject({ totalRuns: 0, legalBalls: 1 });
    for (const batterRuns of [4, 6]) match = scoreDelivery(match, { batterRuns }).next;
    expect(match.scoreboard).toMatchObject({ totalRuns: 10, runRate: 20, overs: "0.3" });
    expect(match.stats["Falcons 1"].runs).toBe(10);
    expect(overs(14)).toBe("2.2");
    expect(runRate(3, 0)).toBe(0);
});

test.each([1, 2, 3])("strike after %i and on sixth ball", batterRuns => {
    const match = demoMatch();
    const { striker, nonStriker } = match.scoreboard;
    const first = scoreDelivery(match, { batterRuns });
    expect(first.next.scoreboard.striker).toBe(batterRuns % 2 ? nonStriker : striker);
    const sixth = scoreDelivery(play(match, 5), { batterRuns });
    expect(sixth.ball.overComplete).toBe(true);
    expect(sixth.next.scoreboard.striker).toBe(batterRuns % 2 ? striker : nonStriker);
    expect(sixth.next.scoreboard.bowler).not.toBe(match.scoreboard.bowler);
});

test("extras do not finish overs or rotate on penalty runs", () => {
    const match = play(demoMatch(), 5);
    const wide = scoreDelivery(match, { extraType: "wide" });
    expect(wide.ball).toMatchObject({ isLegal: false, overComplete: false, extras: 1, ballNumber: 6 });
    expect(wide.next.scoreboard.striker).toBe(match.scoreboard.striker);
    const noBall = scoreDelivery(wide.next, { extraType: "noBall", batterRuns: 1 });
    expect(noBall.next.scoreboard).toMatchObject({ totalRuns: 3, legalBalls: 5, striker: "Falcons 2" });
    expect(noBall.next.stats["Falcons 1"].runs).toBe(1);
    expect(() => scoreDelivery(match, { extraType: "noBall", isWicket: true })).toThrow();
});

test("bowled dismissal replaces striker and tenth wicket ends innings", () => {
    const match = play(demoMatch(), 1, { isWicket: true });
    expect(match.scoreboard).toMatchObject({ wickets: 1, striker: "Falcons 3" });
    expect(match.stats["Tigers 7"].wickets).toBe(1);
    expect(match.stats["Falcons 1"].out).toBe(true);
    const chase = play(match, 9, { isWicket: true });
    expect(chase.scoreboard).toMatchObject({ innings: 2, target: 1, wickets: 0 });
    const win = scoreDelivery(chase, { extraType: "wide" });
    expect(win.ball.matchComplete).toBe(true);
    expect(win.next.scoreboard.matchCycle).toBe(2);
});

test("20 overs end each innings and preserve final snapshots", () => {
    const first = scoreDelivery(play(demoMatch(), 119), { batterRuns: 4 });
    expect(first.ball.scoreboard.overs).toBe("20.0");
    expect(first.next.scoreboard.target).toBe(5);
    const finish = scoreDelivery(play(first.next, 119), {});
    expect(finish.ball.matchComplete).toBe(true);
    expect(finish.next.lastSeq).toBe(240);
});
