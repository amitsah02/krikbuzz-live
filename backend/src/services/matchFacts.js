import Match from "../models/Match.js";
import Ball from "../models/Ball.js";
import { deliveryLines } from "./commentary.js";

export async function matchFacts(matchId) {
    const match = await Match.findOne({ matchId }, "scoreboard stats lastSeq").lean();
    if (!match) return null;
    const { scoreboard: s, lastSeq, stats } = match;
    const { matchCycle, innings, totalRuns, wickets, battingTeam, bowlingTeam, target } = s;
    // The checkpoint freezes the upper bound even if another delivery arrives during the read.
    const balls = await Ball.find({ matchId, matchCycle, innings, seq: { $lte: lastSeq } },
        "seq over batsman batterRuns extraType extras isWicket totalRuns overComplete").sort({ seq: 1 }).lean();
    const remaining = 120 - s.legalBalls;
    const needed = target ? Math.max(0, target - totalRuns) : 0;
    const last = balls.at(-1);
    const completed = balls.findLast(ball => ball.overComplete);
    const batters = Object.entries(stats).filter(([, p]) => p.ballsFaced || p.runs || p.out);
    const best = Math.max(0, ...batters.map(([, p]) => p.runs));
    const leaders = batters.filter(([, p]) => p.runs === best).map(([name]) => name);
    const fours = balls.filter(b => b.batterRuns === 4).length;
    const sixes = balls.filter(b => b.batterRuns === 6).length;
    const extras = balls.reduce((sum, b) => sum + b.extras, 0);
    const facts = {
        score: `${battingTeam} are ${totalRuns}/${wickets} after ${s.overs} overs.`,
        wickets: `${battingTeam} have lost ${wickets} wickets.`,
        innings: `It is innings ${innings}.`,
        overs: `${s.overs} overs have been bowled.`,
        rate: `The current run rate is ${s.runRate.toFixed(2)}.`,
        top: leaders.length ? `Top scorer${leaders.length > 1 ? "s" : ""}: ${leaders.join(", ")} with ${best} runs.`
            : "No batter has recorded a score yet.",
        teams: `${battingTeam} are batting and ${bowlingTeam} are bowling.`,
        boundaries: `Boundaries this innings: ${fours} ${fours === 1 ? "four" : "fours"} and ${sixes} ${sixes === 1 ? "six" : "sixes"}.`,
        extras: `Extras this innings: ${extras}.`,
        last: last ? deliveryLines(last)[0] : "No delivery yet in this innings.",
        recent: completed ? `Over ${completed.over} yielded ${balls.filter(b => b.over === completed.over)
            .reduce((sum, b) => sum + b.totalRuns, 0)} runs.` : "No completed over yet in this innings.",
        target: target ? `The target is ${target}.` : "No target has been set yet.",
        needed: target ? `${battingTeam} need ${needed} runs.` : "The chase has not started.",
        remaining: `${remaining} legal balls remain in this innings.`,
        required: target && remaining ? `The required run rate is ${(needed * 6 / remaining).toFixed(2)}.` : "No required rate is available.",
        result: "The current match is still in progress."
    };
    for (const [name, player] of Object.entries(stats)) {
        facts["player:" + name] = `${name} has ${player.runs} runs from ${player.ballsFaced} balls faced.`;
    }
    if (matchCycle > 1) {
        const final = await Ball.findOne({ matchId, matchCycle: matchCycle - 1, matchComplete: true,
            seq: { $lte: lastSeq } }, "scoreboard").lean();
        if (final) {
            const end = final.scoreboard;
            const winner = end.totalRuns >= end.target ? end.battingTeam : end.bowlingTeam;
            facts.previous = end.totalRuns === end.target - 1 ? "The previous match was tied." : `${winner} won the previous match.`;
        }
    }
    return facts;
}
