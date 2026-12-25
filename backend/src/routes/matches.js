import { Router } from "express";
import { listMatches, replay, simulate } from "../controllers/matches.js";
import { authenticate, authorize } from "../middleware/auth.js";

const router = Router();
router.get("/", listMatches);
router.get("/:id/balls", replay);
router.post("/:id/simulate", authenticate, authorize("admin"), simulate);

export default router;
