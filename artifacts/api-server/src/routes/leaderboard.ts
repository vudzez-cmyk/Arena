import { Router, type IRouter } from "express";
import { desc, sql, inArray } from "drizzle-orm";
import { db, playersTable, teamsTable, tournamentEntriesTable } from "@workspace/db";

const router: IRouter = Router();

const kdOf = (kills: number, deaths: number) =>
  deaths === 0 ? kills : Math.round((kills / deaths) * 100) / 100;

const winrateOf = (wins: number, losses: number) => {
  const total = wins + losses;
  return total === 0 ? 0 : Math.round((wins / total) * 100);
};

router.get("/leaderboard/players", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(playersTable)
    .where(sql`${playersTable.gameNickname} <> ''`)
    .orderBy(desc(playersTable.rating), desc(playersTable.wins))
    .limit(100);
  res.json({
    players: rows.map((p, i) => ({
      place: i + 1,
      id: p.id,
      nickname: p.gameNickname,
      avatar: p.avatar,
      verified: p.verified,
      rating: p.rating,
      kd: p.kills > 0 || p.deaths > 0 ? kdOf(p.kills, p.deaths) : p.kd,
      winrate: winrateOf(p.wins, p.losses),
      wins: p.wins,
    })),
  });
});

router.get("/leaderboard/teams", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(teamsTable)
    .orderBy(desc(teamsTable.rating), desc(teamsTable.wins))
    .limit(100);
  const ids = rows.map((t) => t.id);
  const tournamentCounts = ids.length
    ? await db
        .select({
          teamId: tournamentEntriesTable.teamId,
          n: sql<number>`count(*)::int`,
        })
        .from(tournamentEntriesTable)
        .where(inArray(tournamentEntriesTable.teamId, ids))
        .groupBy(tournamentEntriesTable.teamId)
    : [];
  const countBy = new Map(tournamentCounts.map((c) => [c.teamId, c.n]));
  res.json({
    teams: rows.map((t, i) => ({
      place: i + 1,
      id: t.id,
      name: t.name,
      rating: t.rating,
      wins: t.wins,
      tournaments: countBy.get(t.id) ?? 0,
      winrate: t.played === 0 ? 0 : Math.round((t.wins / t.played) * 100),
    })),
  });
});

export default router;
