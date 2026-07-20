import { Router, type IRouter } from "express";
import { desc, eq } from "drizzle-orm";
import { db, playersTable, matchStatsTable } from "@workspace/db";

const router: IRouter = Router();

// Public player profile: stats + recent match history. Opened from the
// leaderboard and the global chat.
router.get("/players/:id", async (req, res): Promise<void> => {
  if (!req.player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const id = Number(req.params.id);
  const [p] = await db
    .select()
    .from(playersTable)
    .where(eq(playersTable.id, id));
  if (!p || p.gameNickname === "") {
    res.status(404).json({ error: "Игрок не найден" });
    return;
  }
  const recent = await db
    .select()
    .from(matchStatsTable)
    .where(eq(matchStatsTable.playerId, id))
    .orderBy(desc(matchStatsTable.id))
    .limit(10);
  const played = p.wins + p.losses;
  res.json({
    id: p.id,
    nickname: p.gameNickname,
    avatar: p.avatar,
    verified: p.verified,
    rating: p.rating,
    wins: p.wins,
    losses: p.losses,
    winrate: played > 0 ? Math.round((p.wins / played) * 100) : 0,
    kills: p.kills,
    deaths: p.deaths,
    assists: p.assists,
    kd:
      p.deaths > 0
        ? Math.round((p.kills / p.deaths) * 100) / 100
        : p.kills > 0
          ? p.kills
          : p.kd,
    favoriteGame: p.favoriteGame,
    matches: recent.map((r) => ({
      matchId: r.matchId,
      kills: r.kills,
      deaths: r.deaths,
      assists: r.assists,
      mvp: r.mvp,
      damage: r.damage,
      won: r.won,
      kd: r.deaths === 0 ? r.kills : Math.round((r.kills / r.deaths) * 100) / 100,
      createdAt: r.createdAt.toISOString(),
    })),
  });
});

export default router;
