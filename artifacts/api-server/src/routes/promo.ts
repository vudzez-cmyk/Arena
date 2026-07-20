import { Router, type IRouter } from "express";
import { and, eq, sql } from "drizzle-orm";
import {
  db,
  playersTable,
  promoCodesTable,
  promoRedemptionsTable,
  userMinersTable,
  minersTable,
} from "@workspace/db";
import { RedeemPromoBody } from "@workspace/api-zod";
import {
  loadOwned,
  accrue,
  persistProduced,
  buildMeState,
} from "../lib/mining";

const router: IRouter = Router();

router.post("/me/promo", async (req, res): Promise<void> => {
  const parsed = RedeemPromoBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Неверные данные" });
    return;
  }
  const code = parsed.data.code.trim();
  if (code.length === 0 || code.length > 50) {
    res.status(400).json({ error: "Укажите корректный промокод" });
    return;
  }
  const playerId = req.player?.id;
  if (!playerId) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }

  const now = Date.now();
  try {
    const result = await db.transaction(async (tx) => {
      // Lock the promo row so concurrent redemptions can't oversubscribe uses.
      const [promo] = await tx
        .select()
        .from(promoCodesTable)
        .where(sql`lower(${promoCodesTable.code}) = lower(${code})`)
        .limit(1)
        .for("update");
      if (!promo || !promo.active) return { error: "Промокод не найден" };
      if (promo.maxUses > 0 && promo.usedCount >= promo.maxUses)
        return { error: "Промокод уже исчерпан" };

      const [already] = await tx
        .select()
        .from(promoRedemptionsTable)
        .where(
          and(
            eq(promoRedemptionsTable.promoId, promo.id),
            eq(promoRedemptionsTable.playerId, playerId),
          ),
        )
        .limit(1);
      if (already) return { error: "Вы уже использовали этот промокод" };

      const [player] = await tx
        .select()
        .from(playersTable)
        .where(eq(playersTable.id, playerId))
        .limit(1)
        .for("update");
      if (!player) return { error: "Игрок не найден" };

      // Settle pending gold first so income-rate changes stay correct.
      const ownedBefore = await loadOwned(player.id, tx);
      const accrual = accrue(ownedBefore, player.lastAccrualAt.getTime(), now);
      await persistProduced(tx, ownedBefore, accrual);
      let balance = player.goldBalance + accrual.totalPending;
      let discountPercent = player.discountPercent;
      let message = "";

      if (promo.kind === "gold") {
        balance += promo.amountGold;
        message = `Начислено ${promo.amountGold} G 🎉`;
      } else if (promo.kind === "miner") {
        const [miner] = await tx
          .select()
          .from(minersTable)
          .where(eq(minersTable.id, promo.minerId))
          .limit(1);
        if (!miner) return { error: "Промокод настроен неверно, обратитесь в поддержку" };
        const [existing] = await tx
          .select()
          .from(userMinersTable)
          .where(
            and(
              eq(userMinersTable.playerId, player.id),
              eq(userMinersTable.minerId, miner.id),
            ),
          )
          .limit(1);
        if (existing) {
          await tx
            .update(userMinersTable)
            .set({ quantity: existing.quantity + promo.minerQty })
            .where(eq(userMinersTable.id, existing.id));
        } else {
          await tx.insert(userMinersTable).values({
            playerId: player.id,
            minerId: miner.id,
            quantity: promo.minerQty,
          });
        }
        message = `Вам начислен майнер: ${miner.name} ×${promo.minerQty} 🎉`;
      } else if (promo.kind === "discount") {
        if (discountPercent > 0)
          return { error: "У вас уже есть активная скидка" };
        discountPercent = promo.discountPercent;
        message = `Скидка ${promo.discountPercent}% на следующую покупку майнера 🎉`;
      } else {
        return { error: "Промокод настроен неверно" };
      }

      await tx.insert(promoRedemptionsTable).values({
        promoId: promo.id,
        playerId: player.id,
      });
      await tx
        .update(promoCodesTable)
        .set({ usedCount: promo.usedCount + 1 })
        .where(eq(promoCodesTable.id, promo.id));
      await tx
        .update(playersTable)
        .set({
          goldBalance: balance,
          lastAccrualAt: new Date(now),
          discountPercent,
        })
        .where(eq(playersTable.id, player.id));

      const updated = {
        ...player,
        goldBalance: balance,
        lastAccrualAt: new Date(now),
        discountPercent,
      };
      const ownedAfter = await loadOwned(player.id, tx);
      const rateAfter = accrue(ownedAfter, now, now).activeIncomePerHour;
      return {
        message,
        state: buildMeState(updated, ownedAfter, rateAfter, balance, now),
      };
    });

    if ("error" in result) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  } catch (err) {
    req.log?.error({ err }, "redeemPromo failed");
    res.status(500).json({ error: "Не удалось применить промокод" });
  }
});

export default router;
