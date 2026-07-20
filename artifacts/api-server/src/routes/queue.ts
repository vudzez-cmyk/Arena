import { Router, type IRouter } from "express";
import { eq, and, asc, ne, or, inArray, sql } from "drizzle-orm";
import {
  db,
  matchesTable,
  playersTable,
  queueTable,
  type Player,
} from "@workspace/db";
import { isRegistered, notifyPlayerIds } from "../lib/arena";

const router: IRouter = Router();

// GET /api/queue — player's current queue status
router.get("/queue", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const [entry] = await db
    .select()
    .from(queueTable)
    .where(eq(queueTable.playerId, player.id));
  const [countRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(queueTable);

  res.json({
    inQueue: !!entry,
    joinedAt: entry?.joinedAt?.toISOString() ?? null,
    totalInQueue: countRow?.n ?? 0,
  });
});

// POST /api/queue/join — enter the queue; auto-matches if an opponent is waiting
router.post("/queue/join", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  if (!isRegistered(player)) {
    res.status(400).json({
      error: "Сначала укажите игровой ник в настройках профиля",
    });
    return;
  }

  // Reject if the player already has a pending FACEIT match
  const [activeMatch] = await db
    .select({ id: matchesTable.id })
    .from(matchesTable)
    .where(
      and(
        eq(matchesTable.status, "pending"),
        eq(matchesTable.matchType, "faceit"),
        or(
          eq(matchesTable.playerAId, player.id),
          eq(matchesTable.playerBId, player.id),
        ),
      ),
    )
    .limit(1);
  if (activeMatch) {
    res
      .status(400)
      .json({ error: "У вас уже есть активный матч", matchId: activeMatch.id });
    return;
  }

  // Upsert into queue (idempotent)
  await db
    .insert(queueTable)
    .values({ playerId: player.id, rating: player.rating })
    .onConflictDoNothing();

  // Try to pair with the longest-waiting opponent
  const match = await tryMatch(player);

  if (match) {
    const opponentId =
      match.playerAId === player.id ? match.playerBId! : match.playerAId!;
    void notifyPlayerIds(
      [opponentId],
      `⚔️ Матч найден! Открой приложение → Матч #${match.id}`,
    );
    res.json({ ok: true, matched: true, matchId: match.id });
  } else {
    res.json({ ok: true, matched: false, matchId: null });
  }
});

// POST /api/queue/leave — exit the queue
router.post("/queue/leave", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  await db.delete(queueTable).where(eq(queueTable.playerId, player.id));
  res.json({ ok: true });
});

/**
 * Pick the longest-waiting opponent and create a FACEIT match.
 * Uses SELECT FOR UPDATE to prevent race conditions.
 */
async function tryMatch(
  player: Player,
): Promise<typeof matchesTable.$inferSelect | null> {
  return db.transaction(async (tx) => {
    const [opponent] = await tx
      .select()
      .from(queueTable)
      .where(ne(queueTable.playerId, player.id))
      .orderBy(asc(queueTable.joinedAt))
      .limit(1)
      .for("update");

    if (!opponent) return null;

    // Remove both atomically before creating the match
    await tx
      .delete(queueTable)
      .where(inArray(queueTable.playerId, [player.id, opponent.playerId]));

    const [match] = await tx
      .insert(matchesTable)
      .values({
        matchType: "faceit",
        playerAId: player.id,
        playerBId: opponent.playerId,
        seededAt: new Date(),
      })
      .returning();

    return match ?? null;
  });
}

export default router;
