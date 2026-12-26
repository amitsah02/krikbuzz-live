import { expect, test } from "vitest";
import { problemWith, tidy } from "./commentaryCheck.js";

const make = (batterRuns, more = {}) => ({ batsman: "Falcons 1", batterRuns, extraType: null, isWicket: false,
    scoreboard: { totalRuns: 45, wickets: 3, battingTeam: "Falcons", bowlingTeam: "Tigers" }, ...more });
const balls = {
    dot: make(0), one: make(1), two: make(2), three: make(3), four: make(4), six: make(6), wicket: make(0, { isWicket: true }),
    wide: make(0, { extraType: "wide" }), noBall: make(0, { extraType: "noBall" }), noBall1: make(1, { extraType: "noBall" }),
    noBall4: make(4, { extraType: "noBall" })
};
const problem = (line, ball) => problemWith(tidy(line), ball);
// Lists the lines that were judged wrongly, so a failure shows exactly which ones.
const refused = (kind, ...lines) => lines.filter(line => problem(line, balls[kind]) !== null);
const accepted = (kind, ...lines) => lines.filter(line => problem(line, balls[kind]) === null);

test("accepts lively lines that say only what is stored", () => {
    expect([
        ...refused("dot", "Nothing doing. Falcons 1 has to wait.", "Quiet one, and Falcons stay on 45/3.", "Falcons 1 waits, faces a dot ball.",
            "Dot ball. Falcons 1 is kept quiet.", "Falcons 1 is denied a run. No run there."),
        ...refused("one", "Falcons 1 keeps the score ticking with a single.", "Falcons 1 picks up a single. Keeps the score ticking.",
            "Falcons 1 lifts the total to 45/3 with a single.", "Falcons 1 adds one, Falcons now 45/3.",
            "Falcons 1 keeps the score ticking with a single. Helps the total along."),
        ...refused("two", "A handy couple of runs there for Falcons 1.", "Falcons 1 grabs a couple. Falcons up to 45/3."),
        ...refused("three", "Falcons 1 gathers three good runs. Falcons move up to 45/3."),
        ...refused("four", "Up goes the total as Falcons 1 finds the fence for four.", "Four! Falcons 1 reaches the boundary, total climbs."),
        ...refused("six", "Six! Falcons 1 clears the ropes. Falcons jump to 45/3!", "That’s a maximum from Falcons 1.", "Falcons 1 sends that over the boundary."),
        ...refused("wicket", "Bowled! Falcons 1 has to go, and that is a big blow for Falcons.", "Gone! Falcons 1 is out, Falcons slip to 45/3.",
            "Falcons lose Falcons 1 with the board on 45/3.", "That is the end of Falcons 1.", "Falcons 1 is out, departs."),
        ...refused("wide", "That is wide, and Falcons take the gift. Total now 45/3.", "Wide! Falcons collect a welcome extra."),
        ...refused("noBall", "No\u2011ball! A bonus run for Falcons."),
        ...refused("noBall4", "No ball! A bonus run for Falcons, and Falcons 1 hits a four.")
    ]).toEqual([]);
});

test("refuses details that were never stored", () => {
    expect([
        ...accepted("one", "Falcons 1 nudges a single.", "Falcons 1 takes a quick single."),
        ...accepted("four", "Falcons 1 drives through cover for four!", "Four! Falcons 1 finds the boundary at midwicket.", "Another four for Falcons 1!",
            "Four for Falcons 1, his first boundary."),
        ...accepted("six", "Falcons 1 smashes it into the crowd for six!", "Falcons 1 takes six from the over."),
        ...accepted("dot", "Falcons 1 defends, dot ball.", "Falcons 1 misses, no run.", "Falcons 1 is still on zero."),
        ...accepted("wicket", "Falcons 1 is caught at slip.", "Falcons 1 is out hit wicket.", "Falcons 1 leaves the ball and is bowled.", "Falcons 1 is out for a big score.")
    ]).toEqual([]);
});

test("refuses the wrong player, runs, score, event or credit", () => {
    expect([
        ...accepted("one", "Falcons 2 takes a single.", "Falcons 11 takes a single.", "Falcons 1 takes a single and Falcons are 46/3.", "Falcons move to 45/3."),
        ...accepted("two", "Falcons 1 scores 4 runs!", "Falcons 1 picks up a couple of extra runs."),
        ...accepted("three", "Falcons 1 finds the fence for three."),
        ...accepted("four", "Six! Falcons 1 clears the boundary.", "Falcons 1 sends that over the ropes for four.", "Falcons 4 finds the boundary."),
        ...accepted("six", "Falcons 1 sends it along the rope for six.", "Six! Falcons 1 sails over the ropes."),
        ...accepted("dot", "Falcons 1 is out!", "Falcons 1 has to go, no run.", "Falcons 1 keeps the score ticking with a dot ball."),
        ...accepted("wicket", "Tigers 7 bowled Falcons 1!", "Falcons 1 takes a wicket!", "A big wicket for Falcons! Falcons 1 is out."),
        ...accepted("wide", "Falcons 1 takes a single, wide.", "Wide! Falcons 1 earns an extra.", "A wide ball from Falcons 1."),
        ...accepted("noBall", "No-ball! A bonus run for Falcons, and Falcons 1 adds two."),
        ...accepted("noBall4", "No-ball! One extra for Falcons.", "No-ball, and Falcons 1 hits a boundary for four extra runs.",
            "Falcons 1 hits a four.", "No-ball, and Falcons 1 keeps the score ticking.")
    ]).toEqual([]);
});

test("refuses true words that add up to something false", () => {
    expect([
        ...accepted("one", "Falcons 1 gets off the board with a single.", "Falcons stay on 45/3 as Falcons 1 takes one."),
        ...accepted("four", "Falcons 1 hits a boundary and adds four more runs.", "Falcons 1 hits four, four and four.", "Falcons 1 moves to 4.",
            "Falcons 1 moves to 45/3.", "Falcons 1 adds four to the score of 45/3.", "Falcons 1 reaches a total of four.",
            "Falcons 1 hits a four and a boundary.", "Falcons 1 hits 4.4 runs.", "Falcons 1 hits four, 4,45/3.", "Four! Falcons 1 finds the fence, 45/3.2.",
            "4.45/3. Falcons 1 finds the fence."),
        ...accepted("two", "Falcons 1 takes two and two."), ...accepted("noBall1", "No-ball, Falcons 1 adds just one to the total."),
        ...accepted("wide", "Wide, Falcons add an extra run and Falcons collect a bonus run.", "Wide! Falcons take a gift and a bonus."),
        ...accepted("dot", "Dot ball, and the score climbs to 45/3.", "That is not a dot ball.", "Falcons are scoreless.", "No run, Falcons 1 score stays at 45/3."),
        ...accepted("wicket", "Falcons 1 falls and the total drops to 45/3.", "Falcons 1 falls and it is over for Falcons.", "Falcons 1 is out and Falcons lose!",
            "Falcons are all out! Falcons 1 departs.", "Falcons 1 is out, and the side is bowled out.", "Falcons 1 bowled that ball, wicket!", "Falcons lose Falcons 1 and a wicket.", "Falcons 1 leaves and bowled.",
            "Falcons slip to 45/3 and has to go. Falcons 1 is bowled.", "Falcons 1 is bowled, Falcons drop to 45/3 and has to go."),
        ...accepted("noBall4", "No-ball, and Falcons 1 hits four, lifting the total by four.")
    ]).toEqual([]);
});

test("refuses true clauses joined so that they read as something false", () => {
    expect([
        ...accepted("four", "Four and four for Falcons 1.", "A four and a boundary for Falcons 1.", "Falcons climb to 45/3 and four for Falcons 1.", "Four! Falcons 1 takes Falcons."),
        ...accepted("one", "One run and a single for Falcons 1.", "Falcons jump to 45/3 and a single for Falcons 1."),
        ...accepted("two", "Two runs and a couple for Falcons 1."), ...accepted("six", "A six with a maximum for Falcons 1.", "Six! Falcons 1 brings the total."),
        ...accepted("noBall4", "No-ball! Falcons 1 hits a four and a bonus run.", "No-ball! Falcons take the gift and four. Falcons 1 finds the fence."),
        ...accepted("noBall1", "No-ball! Falcons 1 takes a single and one extra.", "No-ball! Falcons 1 takes a single as a bonus run for Falcons."),
        ...accepted("wide", "Wide! Falcons jump to 45/3 and a bonus run.", "Wide! Falcons are now 45/3 with one extra."),
        ...accepted("wicket", "Falcons slip to 45/3 and out. Falcons 1 departs.", "Falcons drop to 45/3, out! Falcons 1 falls.", "Falcons are now 45/3 and gone. Falcons 1 falls.")
    ]).toEqual([]);
    // The same joiners are fine where they do not add anything up.
    expect([
        ...refused("four", "Falcons climb to 45/3 with a four from Falcons 1.", "Falcons 1 hits a four and Falcons climb to 45/3."),
        ...refused("noBall1", "No-ball and a single for Falcons 1.", "No-ball! A bonus run for Falcons and a single for Falcons 1.",
            "No-ball! Falcons 1 takes a single and a bonus run for Falcons."), ...refused("wide", "Wide and a bonus run for Falcons."),
        ...refused("wicket", "Falcons 1 departs, bowled.", "Falcons lose Falcons 1, bowled.", "Falcons lose Falcons 1 and drop to 45/3."),
        ...refused("six", "Six! And Falcons 1 clears the ropes."), ...refused("four", "Four! And four for Falcons 1."), ...refused("dot", "Falcons stay on 45/3 and no run for Falcons 1.")
    ]).toEqual([]);
});

test("a team named once may carry over to the next clause, a batter's runs may not", () => {
    expect(refused("wide", "Wide! Falcons take the gift and climb to 45/3.", "Wide! Falcons get a bonus run, move up to 45/3.")).toEqual([]);
    expect([...accepted("wide", "Wide! Falcons take the gift and get a bonus run."),
        ...accepted("one", "Falcons 1 adds a single. Moves up to 45/3.", "Falcons 1 adds a single, takes one run.")]).toEqual([]);
});

test("handles names and scores that overlap, and unsafe text", () => {
    const named = (batsman, battingTeam, totalRuns = 45, wickets = 3) => make(4, { batsman, scoreboard: { totalRuns, wickets, battingTeam } });
    expect(problem("Royal hits a four. Royal Challengers climb to 45/3.", named("Royal", "Royal Challengers"))).toBeNull();
    expect(problem("Falcons 1 hits a four. Falcons 1/1.", named("Falcons 1", "Falcons", 1, 1))).toBeNull();
    expect(problem("O’Brien hits a four.", named("O'Brien", "Falcons"))).toBeNull();
    expect(problem("O'Brien hits a four.", named("O’Brien", "Falcons"))).toBeNull();
    expect(problem("De Villiers hits a four.", named("de Villiers", "Falcons"))).toBeNull();
    expect(problem("Six hits a six.", { ...named("Six", "Falcons"), batterRuns: 6 })).toBeNull();
    expect(problem("Falcons 1 hits a four.", { ...balls.four, batsman: undefined })).toBe("ball has no batter or team");
    expect(problem("Falcons 1 hits a four.", make(4, { scoreboard: { totalRuns: 45, wickets: 3 } }))).toBe("ball has no batter or team");
    expect(tidy("Four!\u001b[31m Falcons 1\u0007 hits a four.")).toBe("Four! [31m Falcons 1 hits a four.");
    expect(problem("Smith 4 hits a four.", named("Smith", "Falcons"))).toEqual(expect.any(String));
    expect(problem("Falcons Four hits a four, Falcons 1.", balls.four)).toEqual(expect.any(String));
    const longName = "A".repeat(110);
    expect(problem(longName + " hits a four.", named(longName, "Falcons"))).toBe("empty, too long or unsafe");
    expect(accepted("four", "Falcons 1's total rises to 45/3 with a four.", "Four! @b finds the boundary.", "Four! Falcons 1 finds the boundary. <b>45/3</b>",
        "Four for Falcons 1! " + "Up goes the total. ".repeat(8), "", null)).toEqual([]);
});

test("says which clause was refused, so new wording can be added", () => {
    expect(problem("Four! Falcons 1 pulls it.", balls.four)).toBe('"@b pulls it" is not known to be true for this ball');
    expect(problem("Up goes the total.", balls.four)).toBe("event or runs missing");
    expect(problem("Four! Up goes the total.", balls.four)).toBe("batter missing");
    expect(problem("Bowled! Falcons slip to 45/3.", balls.wicket)).toBe("batter missing");
    expect(problem("Four and four for Falcons 1.", balls.four)).toBe('"four for @b" cannot follow "and"');
});
