import { Router } from "express";
import { ask } from "../controllers/ask.js";
import { history, postChat } from "../controllers/chat.js";
import { listMatches, replay, simulate } from "../controllers/matches.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { submit, eligibility, predictionHistory, rankings } from "../controllers/predictions.js";

const router = Router();
router.get("/", listMatches);
router.post("/:id/ask", ask);
router.get("/:id/chat", history);
router.post("/:id/chat", authenticate, authorize("fan"), postChat);
router.get("/:id/balls", replay);
router.get("/:id/leaderboard", rankings);
router.get("/:id/predictions", authenticate, authorize("fan"), eligibility);
router.get("/:id/predictions/history", authenticate, authorize("fan"), predictionHistory);
router.post("/:id/predictions", authenticate, authorize("fan"), submit);
router.post("/:id/simulate", authenticate, authorize("admin"), simulate);

export default router;
