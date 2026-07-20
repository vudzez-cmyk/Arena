import { Router, type IRouter } from "express";
import { desc, eq } from "drizzle-orm";
import { db, withdrawalsTable, playersTable } from "@workspace/db";
import {
  ListWithdrawalsResponse,
  CreateWithdrawalBody,
  CreateWithdrawalResponse,
} from "@workspace/api-zod";
import {
  loadOwned,
  accrue,
  persistProduced,
} from "../lib/mining";

type WithdrawalRow = typeof withdrawalsTable.$inferSelect;

const toDto = (w: WithdrawalRow) => ({
  id: w.id,
  amountGold: w.amountGold,
  method: w.method === "id" ? "id" : "skin",
  // `destination` holds either the skin name (skin method) or the game ID.
  item: w.method === "id" ? "" : w.destination,
  gameId: w.method === "id" ? w.destination : "",
  screenshot: w.screenshot,
  status: w.status,
  createdAt: w.createdAt.toISOString(),
});

const router: IRouter = Router();

router.get("/withdrawals", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.json([]);
    return;
  }
  const rows = await db
    .select()
    .from(withdrawalsTable)
    .where(eq(withdrawalsTable.playerId, player.id))
    .orderBy(desc(withdrawalsTable.createdAt));
  res.json(ListWithdrawalsResponse.parse(rows.map(toDto)));
});

router.post("/withdrawals", async (req, res): Promise<void> => {
  const parsed = CreateWithdrawalBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Неверные данные" });
    return;
  }
  const { amountGold, method } = parsed.data;
  const item = (parsed.data.item ?? "").trim();
  const screenshot = parsed.data.screenshot ?? "";
  const gameId = (parsed.data.gameId ?? "").trim();
  if (!(amountGold >= 1)) {
    res.status(400).json({ error: "Некорректная сумма вывода" });
    return;
  }

  // `destination` stores the item name (skin method) or the game ID (id method).
  let destination: string;
  if (method === "id") {
    if (gameId.length === 0 || gameId.length > 100) {
      res.status(400).json({ error: "Укажите игровой ID" });
      return;
    }
    destination = gameId;
  } else {
    if (item.length === 0 || item.length > 200) {
      res.status(400).json({ error: "Укажите выставленный предмет" });
      return;
    }
    if (!screenshot.startsWith("data:image/") || screenshot.length > 8_000_000) {
      res.status(400).json({ error: "Прикрепите корректный скриншот" });
      return;
    }
    destination = item;
  }

  const playerId = req.player?.id;
  if (!playerId) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }

  const now = Date.now();
  try {
    // Balance check + settle + deduct + insert happen atomically under a row
    // lock on the player, so racing withdrawals can't overspend the balance.
    const result = await db.transaction(async (tx) => {
      const [player] = await tx
        .select()
        .from(playersTable)
        .where(eq(playersTable.id, playerId))
        .limit(1)
        .for("update");
      if (!player) return { error: "noplayer" as const };

      const owned = await loadOwned(player.id, tx);
      const accrual = accrue(owned, player.lastAccrualAt.getTime(), now);
      const balance = player.goldBalance + accrual.totalPending;
      if (amountGold > balance) return { error: "insufficient" as const };

      await persistProduced(tx, owned, accrual);
      // Exact (unrounded) settle — stays in lockstep with producedGold; the
      // stored balance is display-rounded only when returned via buildMeState.
      await tx
        .update(playersTable)
        .set({
          goldBalance: balance - amountGold,
          lastAccrualAt: new Date(now),
        })
        .where(eq(playersTable.id, player.id));

      const [created] = await tx
        .insert(withdrawalsTable)
        .values({
          playerId: player.id,
          amountGold,
          method: method === "id" ? "id" : "skin",
          destination,
          screenshot: method === "id" ? "" : screenshot,
          status: "pending",
        })
        .returning();
      return { created: created! };
    });

    if ("error" in result) {
      if (result.error === "insufficient") {
        res.status(400).json({ error: "Недостаточно средств на балансе" });
      } else {
        res.status(404).json({ error: "Игрок не найден" });
      }
      return;
    }

    res.status(201).json(CreateWithdrawalResponse.parse(toDto(result.created)));
  } catch (err) {
    req.log?.error({ err }, "createWithdrawal failed");
    res.status(500).json({ error: "Не удалось создать заявку" });
  }
});

export default router;
