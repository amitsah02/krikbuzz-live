export function overs(legalBalls) {
    return Math.floor(legalBalls / 6) + "." + legalBalls % 6;
}

export function runRate(runs, legalBalls) {
    return legalBalls ? runs * 6 / legalBalls : 0;
}

function startInnings(teams, matchCycle, target = null) {
    const [batting, bowling] = target === null ? teams : [teams[1], teams[0]];
    return {
        matchCycle, innings: target === null ? 1 : 2, target, status: "live",
        battingTeam: batting.name, bowlingTeam: bowling.name,
        striker: batting.players[0], nonStriker: batting.players[1], bowler: bowling.players[6],
        totalRuns: 0, wickets: 0, legalBalls: 0, overs: "0.0", runRate: 0
    };
}

function freshStats(teams) {
    const stats = {};
    for (const team of teams) {
        for (const player of team.players) {
            stats[player] = { runs: 0, ballsFaced: 0, out: false, ballsBowled: 0, conceded: 0, wickets: 0 };
        }
    }
    return stats;
}

export function demoMatch() {
    const teams = ["Falcons", "Tigers"].map(name => ({
        name, players: Array.from({ length: 11 }, (_, i) => name + " " + (i + 1))
    }));
    return { matchId: "demo", teams, lastSeq: 0, scoreboard: startInnings(teams, 1), stats: freshStats(teams) };
}

function swapStrike(score) {
    [score.striker, score.nonStriker] = [score.nonStriker, score.striker];
}

export function scoreDelivery(match, { batterRuns = 0, extraType = null, isWicket = false }) {
    const { teams, matchId } = match;
    const score = { ...match.scoreboard };
    const stats = structuredClone(match.stats);
    const { striker: batsman, bowler, innings, matchCycle } = score;
    const batting = teams[innings - 1];
    const bowling = teams[2 - innings];
    const isLegal = extraType === null;
    if (![null, "wide", "noBall"].includes(extraType) || ![0, 1, 2, 3, 4, 6].includes(batterRuns)
        || (extraType === "wide" && batterRuns) || (isWicket && (!isLegal || batterRuns))) {
        throw new Error("Invalid delivery");
    }

    const extras = isLegal ? 0 : 1;
    const totalRuns = batterRuns + extras;
    const over = Math.floor(score.legalBalls / 6) + 1;
    const ballNumber = score.legalBalls % 6 + 1;
    score.totalRuns += totalRuns;
    stats[batsman].runs += batterRuns;
    stats[bowler].conceded += totalRuns;
    if (extraType !== "wide") stats[batsman].ballsFaced++;
    if (isLegal) {
        score.legalBalls++;
        stats[bowler].ballsBowled++;
    }
    if (isWicket) {
        stats[batsman].out = true;
        stats[bowler].wickets++;
        score.wickets++;
        score.striker = batting.players[score.wickets + 1] ?? null;
    }
    if (batterRuns % 2) swapStrike(score);

    score.overs = overs(score.legalBalls);
    score.runRate = runRate(score.totalRuns, score.legalBalls);
    const overComplete = isLegal && score.legalBalls % 6 === 0;
    const inningsComplete = score.wickets === 10 || score.legalBalls === 120 ||
        (innings === 2 && score.totalRuns >= score.target);
    const matchComplete = inningsComplete && innings === 2;
    if (inningsComplete) {
        score.status = matchComplete ? "matchComplete" : "inningsComplete";
    } else if (overComplete) {
        swapStrike(score);
        score.bowler = bowling.players[6 + over % 5];
    }

    const seq = match.lastSeq + 1;
    if (!Number.isSafeInteger(seq)) throw new Error("Sequence exhausted");
    const ball = {
        matchId, seq, matchCycle, innings, over, ballNumber, batsman, bowler,
        batterRuns, extras, extraType, totalRuns, isLegal, isWicket,
        dismissal: isWicket ? "bowled" : null, scoreboard: score,
        overComplete, inningsComplete, matchComplete, commentary: ""
    };

    // The delivery retains the final score even when the next innings starts immediately.
    let scoreboard = score;
    if (matchComplete) scoreboard = startInnings(teams, matchCycle + 1);
    else if (inningsComplete) scoreboard = startInnings(teams, matchCycle, score.totalRuns + 1);

    const next = { matchId, teams, lastSeq: seq, scoreboard, stats: matchComplete ? freshStats(teams) : stats };
    return { ball, next };
}
