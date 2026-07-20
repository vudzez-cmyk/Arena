import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, playersTable } from "@workspace/db";
import { dailyInfo } from "../lib/dailyReward";

const router: IRouter = Router();

router.post("/daily/claim", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const result = await db.transaction(async (tx) => {
    const [p] = await tx
      .select()
      .from(playersTable)
      .where(eq(playersTable.id, player.id))
      .for("update");
    if (!p) return { error: "Игрок не найден" };
    const now = new Date();
    const info = dailyInfo(p.lastDailyAt, p.dailyStreak, now);
    if (!info.available)
      return { error: "Награда уже получена — возвращайтесь завтра!" };
    await tx
      .update(playersTable)
      .set({
        goldBalance: p.goldBalance + info.reward,
        lastDailyAt: now,
        dailyStreak: info.nextStreak,
      })
      .where(eq(playersTable.id, player.id));
    return { reward: info.reward, streak: info.nextStreak };
  });
  if ("error" in result) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ ok: true, reward: result.reward, streak: result.streak });
});

export default router;
