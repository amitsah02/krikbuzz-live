// Decides whether an AI commentary line says only what the stored ball says.
//
// A line is split into short clauses, for example "Six!", "Falcons 1 clears the ropes" and "Falcons
// jump to 49/1". Every clause must match something that is true for that kind of ball, so the model may
// combine them freely. Anything else is refused: strokes, directions, fielders, crowds, other players,
// wrong runs and claims about other balls.
//
// True clauses can still add up to something false, such as "Four and four for Falcons 1". So a pattern is used
// only once in a line, and a bare item may not be tied on with "and", "as" or "with".
//
// A clause such as "keeps the score ticking" may leave out the batter if they were the last one named.
// In the patterns B, T and S stand for the exact batter, batting team and score after the ball.
// (a|b) means one of these and [a] means optional.

const GOOD = "(good|great|big|handy|useful|nice|lovely|welcome|neat)";
const TOTAL = "(total|score|board|scoreboard|tally)";
const EDGE = "(fence|rope|ropes|boundary)";
const IT = "(that|it|the ball)";
const IS = "[that is|it is]";

const score = [
    `${IS} [now] S`, `[the] ${TOTAL} [is] [now] [reads|says|shows|stands at|sits at|on|at] S`,
    "T [are|is] [now] [on|at] S", "S on the (board|scoreboard)"
];
const up = [
    "T (move|moves|climb|climbs|jump|jumps|rise|rises|go|goes|advance|advances) [on|up|along] to S", "T [are|is] [now] up to S",
    `[the] ${TOTAL} (moves|climbs|jumps|rises|ticks|goes|advances) [on|up|along] [to S]`, `up goes [the] ${TOTAL} [to S]`,
    `(taking|lifting|moving|bringing) (T|the ${TOTAL}) [on|up|along] to S`
];
const down = [
    "T (slip|slips|drop|drops|slide|slides|dip|dips|fall|falls) to S", "T [are|is] [now] (down|reduced) to S", "leaving T (on|at) S"
];
const same = [
    "T (stay|stays|hold|holds|remain|remains) [on|at] S", "T [are|is] still [on|at] S",
    `[the] ${TOTAL} (stays|holds|remains|rests|is still|is unchanged|unchanged) [on|at] [S]`, `no change [to the ${TOTAL}]`
];
const EXTRA = `[${GOOD}] (gift|bonus|extra|extra run|bonus run|gift run)`;
const gift = `(T (take|takes|get|gets|add|adds|collect|collects|earn|earns|are given|is given) [the|a|an|one] ${EXTRA}` +
    `|[a|an|one|1] ${EXTRA} [for T|to T|to the total|for the total])`;

// How many runs the batter made, in words a commentator would use.
const amounts = {
    1: `([just] [a] [${GOOD}] single|[just] (a|one|1) [${GOOD}] run|[just] (one|1))`,
    2: `([just] [a] [${GOOD}] (couple|pair) [of [${GOOD}] runs]|[just] [${GOOD}] (two|2) [${GOOD}] [runs])`,
    3: `([just] [${GOOD}] (three|3) [${GOOD}] [runs])`,
    4: `([a] [${GOOD}] (four|4) [runs]|[a] [${GOOD}] boundary)`,
    6: `([a] [${GOOD}] (six|6) [runs]|[a] [${GOOD}] maximum)`
};

// "event" clauses say what happened, and a line needs one. "more" clauses may be added.
// "call" is a short opening such as "Six!". No pattern may be used twice in a line, so "four and four" is refused.
function runClauses(runs) {
    const amount = amounts[runs];
    const ways = [
        `B (adds|takes|gets|collects|gathers|grabs|finds|scores|earns|nets|banks|picks up|brings) ${amount} [there]`,
        `${IS} ${amount} [there] (for|to|from) B`
    ];
    if (runs === 4) ways.push(`B (finds|reaches|hits) the ${EDGE} [for ${amount}]`, `B sends ${IT} to the ${EDGE} [for ${amount}]`, `B hits ${amount}`);
    if (runs === 6) ways.push(`B clears the ${EDGE} [for ${amount}]`, `B sends ${IT} [sailing|flying] over [the ${EDGE}] [for ${amount}]`, `B hits ${amount}`);
    return { event: [`(${ways.join("|")})`], call: `${IS} ${amount} [there]`, more: [...score, ...up,
        `[B] keeps the ${TOTAL} (ticking|moving) [along|over]`, `[B] helps the ${TOTAL} along`,
        `B (lifts|moves|takes|brings) (T|the ${TOTAL}) ([on|up|along] to S|up|along)`] };
}

const clauses = {
    wicket: {
        event: ["[big] wicket", "bowled", "gone", "out", "B [is] (out|gone|bowled|dismissed|out bowled)", "T lose B",
            `${IS} the end (of|for) B`, "[B] (departs|falls|goes|exits|has to go|must go|has to walk|walks back|walks off)"],
        more: [...score, ...down, `${IS} [a] [big] (blow|loss|setback) (for|to) T`]
    },
    wide: { event: [`${IS} [a] wide [ball|delivery]`], more: [...score, ...up, gift] },
    noBall: { event: [`${IS} [a] no-ball`], more: [...score, ...up, gift] },
    0: {
        event: [
            "B (waits|has to wait|must wait|cannot score|is kept quiet|kept quiet|stays quiet|is denied|denied|is denied a run|denied a run)",
            "(B (faces|gets) a (dot|dot ball|quiet ball)|faces a (dot|dot ball|quiet ball)|B gets nothing|B finds no run|B takes no run|B is kept waiting)",
            `${IS} [a] (dot|dot ball|quiet ball|quiet one|quiet delivery|quiet dot) [for B]`,
            "no (run|runs) [there|for B|from that|from that ball|off that ball|added]",
            "nothing [doing|there|for B|from that|from that ball|off that ball|added]"],
        more: [...score, ...same]
    }
};
for (const runs of [1, 2, 3, 4, 6]) clauses[runs] = runClauses(runs);

// A clause may start with one of these and leave out the batter, if the batter was the last one named.
const FOLLOW_UP = "keeps|helps|departs|falls|goes|exits|has|must|walks|faces";
const followUp = new RegExp(`^(${FOLLOW_UP}) `);
// A clause that starts like this has its own subject or verb.
const fullClauseStart = new RegExp(`^(@[bt]|the|that|it|up|no|nothing|${FOLLOW_UP}) `);

// Turn the short notation above into regular expressions. Innermost brackets go first.
function compile(pattern) {
    let source = pattern.replace(/\b([BTS])\b/g, name => "@" + name.toLowerCase()).replaceAll("(", "(?:");
    while (source.includes("[")) source = source.replace(/( ?)\[([^[\]]*)\]( ?)/, (all, before, inside, after) =>
        // An optional word takes one neighbouring space with it.
        before ? `(?: (?:${inside}))?${after}` : `(?:(?:${inside})${after})?`);
    return new RegExp("^" + source + "$");
}
for (const kind of Object.values(clauses)) {
    kind.event = kind.event.map(compile);
    kind.more = kind.more.map(compile);
    if (kind.call) kind.call = compile(kind.call);
}

// Models like typographic hyphens, quotes and spaces. Store plain ones, and no control characters.
export function tidy(line) {
    if (typeof line !== "string") return null;
    return line.normalize("NFC").replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/[\u2010-\u2012]/g, "-")
        .replace(/[\u2018\u2019]/g, "'").replace(/[\u2013\u2014]/g, " - ").replace(/\s+/g, " ").trim();
}

// Returns what is wrong with a line, or null when every clause of it is true for this ball.
export function problemWith(line, ball) {
    if (!line || line.length > 120 || line.includes("@")) return "empty, too long or unsafe";
    const { batsman, batterRuns, extraType, isWicket, scoreboard: s } = ball;
    const names = s ? [batsman, s.battingTeam] : [batsman];
    if (!names.every(name => typeof name === "string" && name.trim())) return "ball has no batter or team";

    // Swap the exact score and names for markers, so only ordinary words are left. The score goes first
    // and the longer name next, because one can contain the other ("Falcons" and "Falcons 1").
    const facts = [[tidy(batsman), "@b"]];
    if (s) facts.push([tidy(s.battingTeam), "@t"]);
    facts.sort(([a], [b]) => b.length - a.length);
    if (s) facts.unshift([`${s.totalRuns}/${s.wickets}`, "@s"]);
    let text = line;
    for (const [fact, marker] of facts) {
        const escaped = fact.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        // A full name may start a sentence ("De Villiers"). A one-word name could be an ordinary word, so match it exactly.
        text = text.replace(new RegExp(`(?<![\\w@])${escaped}(?!\\w)`, /[\s\d]/.test(fact) ? "gi" : "g"), marker);
    }
    text = text.toLowerCase().replace(/\bthat's\b/g, "that is").replace(/\bit's\b/g, "it is").replace(/\bno ball\b/g, "no-ball");
    if (/\d[^a-z ]+[\d@]|@s[^a-z ]+\d/.test(text)) return "unclear number";

    // Cut the line into clauses. Note when "and", "as" or "with" ties a clause to the one before it in the same sentence.
    const parts = [];
    let joiner = "";
    let newSentence = true;
    text.split(/([.!;:,]| - |\b(?:and|as|with)\b)/).forEach((piece, index) => {
        if (index % 2) {
            if (/[a-z]/.test(piece)) joiner = piece;
            else if (piece !== ",") newSentence = true;
        } else if (piece.trim()) {
            parts.push({ said: piece.trim(), joinedBy: newSentence ? "" : joiner });
            joiner = "";
            newSentence = false;
        }
    });

    const kinds = [clauses[isWicket ? "wicket" : extraType || batterRuns]];
    if (extraType === "noBall" && batterRuns) kinds.push(clauses[batterRuns]);
    const known = kinds.flatMap(kind => [...kind.event, ...(kind.call ? [kind.call] : []), ...kind.more]);
    const used = new Set();
    let before;
    for (const [index, { said, joinedBy }] of parts.entries()) {
        const lastNamed = parts.slice(0, index).findLast(earlier => /@[bt]/.test(earlier.said))?.said;
        if (followUp.test(said + " ") && !lastNamed?.includes("@b")) return `"${said}" does not say who`;
        // "Falcons slip to 45/3, out!" reads as if the whole team were out.
        if (/^(out|gone|bowled)$/.test(said) && lastNamed && !lastNamed.includes("@b")) return `"${said}" does not say who`;
        // "Falcons take the gift and climb to 49/1" leaves out the team the second time, so put it back.
        let part = said;
        let patterns = known.filter(pattern => pattern.test(part));
        if (!patterns.length && lastNamed?.startsWith("@t")) {
            part = "@t " + said;
            patterns = known.filter(pattern => pattern.test(part));
        }
        if (!patterns.length) return `"${said}" is not known to be true for this ball`;
        const fresh = patterns.find(pattern => !used.has(pattern));
        if (!fresh) return `"${said}" repeats an earlier clause`;
        const runs = kinds.find(kind => kind.call && (kind.call === fresh || kind.event.includes(fresh)));
        const isCall = runs?.call === fresh;
        // An opening call comes before the full statement: "Four! Falcons 1 finds the fence", not "takes four and four".
        if (isCall && runs.event.some(event => used.has(event))) return `"${said}" repeats the runs`;
        // After a joining word, a bare item such as "four" or "a bonus run" is added to the clause before it.
        // "Four and four for Falcons 1" or "hits a four and a bonus run" then reads as more than happened.
        const fullClause = fullClauseStart.test(part + " ");
        // "Falcons climb to 49/1 with a single" is fine, because "with" says how.
        const saysHow = joinedBy === "with" && runs && !before.isCall;
        if (joinedBy && !fullClause && !saysHow) {
            // "takes a single and a bonus run for Falcons" is fine too: each item names who gets it.
            const ownerMissing = before.part.includes("@") && !/@[bt]/.test(part);
            if (joinedBy === "as" || before.isCall || before.part.includes("@s") || ownerMissing) return `"${said}" cannot follow "${joinedBy}"`;
        }
        used.add(fresh);
        before = { part, isCall };
    }
    if (!kinds.every(kind => used.has(kind.call) || kind.event.some(event => used.has(event)))) return "event or runs missing";
    return (batterRuns || isWicket) && !text.includes("@b") ? "batter missing" : null;
}
