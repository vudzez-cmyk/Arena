import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, playersTable } from "@workspace/db";
import { RedeemReferralBody } from "@workspace/api-zod";
import { loadPlayerById, loadOwned, accrue, buildMeState } from "../lib/mining";

const router: IRouter = Router();

router.get("/me", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const owned = await loadOwned(player.id);
  const now = Date.now();
  const { totalPending, activeIncomePerHour } = accrue(
    owned,
    player.lastAccrualAt.getTime(),
    now,
  );
  const balance = player.goldBalance + totalPending;
  res.json({
    ...buildMeState(player, owned, activeIncomePerHour, balance, now),
    // --- TOBDO ARENA ---
    gameId: player.gameId,
    gameNickname: player.gameNickname,
    verified: player.verified,
    passPremium: player.passPremium,
    registered: player.gameId.length > 0 && player.gameNickname.length > 0,
    wins: player.wins,
    participations: player.participations,
    kd:
      player.kills > 0 || player.deaths > 0
        ? player.deaths === 0
          ? player.kills
          : Math.round((player.kills / player.deaths) * 100) / 100
        : player.kd,
    rating: player.rating,
    kills: player.kills,
    deaths: player.deaths,
    assists: player.assists,
    losses: player.losses,
    favoriteGame: player.favoriteGame,
  });
});

router.post("/me/referral", async (req, res): Promise<void> => {
  const parsed = RedeemReferralBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Неверные данные" });
    return;
  }
  const code = parsed.data.code.trim();
  if (code.length === 0 || code.length > 50) {
    res.status(400).json({ error: "Укажите корректный код" });
    return;
  }

  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  if (player.referredBy.length > 0) {
    res.status(400).json({ error: "Реферальный код уже введён" });
    return;
  }
  if (code.toLowerCase() === player.referralCode.toLowerCase()) {
    res.status(400).json({ error: "Нельзя ввести собственный код" });
    return;
  }

  await db
    .update(playersTable)
    .set({ referredBy: code })
    .where(eq(playersTable.id, player.id));

  const updated = await loadPlayerById(player.id);
  const owned = await loadOwned(player.id);
  const now = Date.now();
  const { totalPending, activeIncomePerHour } = accrue(
    owned,
    updated!.lastAccrualAt.getTime(),
    now,
  );
  const balance = updated!.goldBalance + totalPending;
  res.json(buildMeState(updated!, owned, activeIncomePerHour, balance, now));
});

export default router;
