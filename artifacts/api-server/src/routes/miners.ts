import { Router, type IRouter } from "express";
import { and, asc, eq } from "drizzle-orm";
import {
  db,
  minersTable,
  userMinersTable,
  playersTable,
  purchasesTable,
} from "@workspace/db";
import { ListMinersResponse, BuyMinerBody } from "@workspace/api-zod";
import {
  loadOwned,
  accrue,
  persistProduced,
  buildMeState,
} from "../lib/mining";

const router: IRouter = Router();

router.get("/miners", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(minersTable)
    .orderBy(asc(minersTable.sortOrder));
  res.json(ListMinersResponse.parse(rows));
});

router.post("/miners/:id/buy", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Неверный ID" });
    return;
  }
  const parsed = BuyMinerBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Неверные данные" });
    return;
  }
  const quantity = parsed.data.quantity;
  if (!Number.isInteger(quantity) || quantity < 1) {
    res.status(400).json({ error: "Количество должно быть целым числом ≥ 1" });
    return;
  }

  const playerId = req.player?.id;
  if (!playerId) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }

  const now = Date.now();
  try {
    // Everything (settle → mutate ownership → persist balance) happens in one
    // transaction with a row lock on the player, so racing purchases can't
    // drop increments or write a stale settled balance.
    const result = await db.transaction(async (tx) => {
      const [miner] = await tx
        .select()
        .from(minersTable)
        .where(eq(minersTable.id, id))
        .limit(1);
      if (!miner) return { error: "notfound" as const };
      if (!miner.available) return { error: "unavailable" as const };

      const [player] = await tx
        .select()
        .from(playersTable)
        .where(eq(playersTable.id, playerId))
        .limit(1)
        .for("update");
      if (!player) return { error: "noplayer" as const };

      // Settle pending gold BEFORE the income rate changes.
      const ownedBefore = await loadOwned(player.id, tx);
      const accrual = accrue(
        ownedBefore,
        player.lastAccrualAt.getTime(),
        now,
      );
      await persistProduced(tx, ownedBefore, accrual);
      // Exact (unrounded) settle — kept in lockstep with producedGold above;
      // buildMeState rounds goldBalance for the API response.
      const settledBalance = player.goldBalance + accrual.totalPending;
      // One-time promo discount on this purchase, consumed after use.
      const discountPercent = player.discountPercent;
      const pricePaid =
        Math.round(miner.price * quantity * (1 - discountPercent / 100) * 100) /
        100;
      const totalSpent = player.totalSpent + pricePaid;

      const [existing] = await tx
        .select()
        .from(userMinersTable)
        .where(
          and(
            eq(userMinersTable.playerId, player.id),
            eq(userMinersTable.minerId, id),
          ),
        )
        .limit(1);
      if (existing) {
        await tx
          .update(userMinersTable)
          .set({ quantity: existing.quantity + quantity })
          .where(eq(userMinersTable.id, existing.id));
      } else {
        await tx
          .insert(userMinersTable)
          .values({ playerId: player.id, minerId: id, quantity });
      }

      await tx.insert(purchasesTable).values({
        playerId: player.id,
        minerId: id,
        quantity,
        pricePaid,
        discountPercent,
      });

      await tx
        .update(playersTable)
        .set({
          goldBalance: settledBalance,
          lastAccrualAt: new Date(now),
          totalSpent,
          discountPercent: 0,
        })
        .where(eq(playersTable.id, player.id));

      const updated = {
        ...player,
        goldBalance: settledBalance,
        lastAccrualAt: new Date(now),
        totalSpent,
        discountPercent: 0,
      };
      const ownedAfter = await loadOwned(player.id, tx);
      // elapsed = 0 (just settled) → only reports the still-earning rate.
      const rateAfter = accrue(ownedAfter, now, now).activeIncomePerHour;
      return {
        state: buildMeState(
          updated,
          ownedAfter,
          rateAfter,
          updated.goldBalance,
          now,
        ),
      };
    });

    if ("error" in result) {
      if (result.error === "notfound") {
        res.status(404).json({ error: "Майнер не найден" });
      } else if (result.error === "unavailable") {
        res.status(400).json({ error: "Майнер пока недоступен" });
      } else {
        res.status(404).json({ error: "Игрок не найден" });
      }
      return;
    }
    res.json(result.state);
  } catch (err) {
    req.log?.error({ err }, "buyMiner failed");
    res.status(500).json({ error: "Не удалось обработать покупку" });
  }
});

export default router;
