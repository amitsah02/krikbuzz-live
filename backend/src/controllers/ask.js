import { matchFacts } from "../services/matchFacts.js";
import { answerQuestion } from "../services/answer.js";
import { reserveAttempt } from "../services/chatLimit.js";

export async function ask(req, res) {
    const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
    if (!question || [...question].length > 500) {
        return res.status(400).json({ error: "Enter a question of 1 to 500 characters" });
    }
    const retry = reserveAttempt("ask:" + req.ip);
    if (retry) {
        res.set("Retry-After", String(retry));
        return res.status(429).json({ error: "Too many questions. Please try again later." });
    }
    const facts = await matchFacts(req.params.id);
    if (!facts) return res.status(404).json({ error: "Match not found" });
    res.json({ answer: await answerQuestion(question, facts) });
}
