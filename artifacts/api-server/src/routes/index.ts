import { Router, type IRouter } from "express";
import healthRouter from "./health";
import meRouter from "./me";
import promoRouter from "./promo";
import minersRouter from "./miners";
import withdrawalsRouter from "./withdrawals";
import arenaRouter from "./arena";
import tournamentsRouter from "./tournaments";
import matchesRouter from "./matches";
import leaderboardRouter from "./leaderboard";
import supportRouter from "./support";
import chatRouter from "./chat";
import dailyRouter from "./daily";
import playersRouter from "./players";
import { playerAuth } from "../lib/auth";

const router: IRouter = Router();

router.use(healthRouter);
// Everything below is per-player and requires Telegram auth (dev fallback
// to the demo player outside production).
router.use(playerAuth);
router.use(meRouter);
router.use(promoRouter);
router.use(minersRouter);
router.use(withdrawalsRouter);
router.use(arenaRouter);
router.use(tournamentsRouter);
router.use(matchesRouter);
router.use(leaderboardRouter);
router.use(supportRouter);
router.use(chatRouter);
router.use(dailyRouter);
router.use(playersRouter);

export default router;
