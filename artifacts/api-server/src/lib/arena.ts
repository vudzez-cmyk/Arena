import { eq, and, inArray, sql } from "drizzle-orm";
import {
  db,
  playersTable,
  tournamentsTable,
  tournamentEntriesTable,
  matchesTable,
  teamsTable,
  teamMembersTable,
  passTasksTable,
  passProgressTable,
  arenaPurchasesTable,
  type Player,
  type Tournament,
} from "@workspace/db";
import { logger } from "./logger";
import { notifyPlayer, postToChannel } from "./notify";

// Prices in coins (internal currency, stored in players.gold_balance).
export const PRICES = {
  verify: 500, // галочка
  nickname: 200, // смена ника
  pass: 1000, // арена-пропуск
} as const;

export const round2 = (n: number) => Math.round(n * 100) / 100;

export function isRegistered(p: Player): boolean {
  return p.gameId.length > 0 && p.gameNickname.length > 0;
}

export function playerPublic(p: Player) {
  return {
    id: p.id,
    nickname: p.gameNickname || p.username,
    avatar: p.avatar,
    verified: p.verified,
    gameId: p.gameId,
  };
}

// ---------------------------------------------------------------- pass tasks

/** DB executor: either the global client or an open transaction. */
export type DbEx = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Increment progress on all tasks of a kind for a player (idempotent-safe). */
export async function bumpTask(
  playerId: number,
  kind: "join_tournament" | "play_match" | "win_match" | "invite_friend",
  inc = 1,
  dbc: DbEx = db,
): Promise<void> {
  const tasks = await dbc
    .select()
    .from(passTasksTable)
    .where(eq(passTasksTable.kind, kind));
  for (const t of tasks) {
    await dbc
      .insert(passProgressTable)
      .values({ playerId, taskId: t.id, progress: inc })
      .onConflictDoUpdate({
        target: [passProgressTable.playerId, passProgressTable.taskId],
        set: {
          progress: sql`LEAST(${passProgressTable.progress} + ${inc}, ${t.goal})`,
        },
      });
  }
}

// ---------------------------------------------------------------- brackets

/** Number of filled slots in a tournament. */
export async function entryCount(tournamentId: number): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(tournamentEntriesTable)
    .where(eq(tournamentEntriesTable.tournamentId, tournamentId));
  return row?.n ?? 0;
}

function shuffle<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = a[i]!;
    a[i] = a[j]!;
    a[j] = tmp;
  }
  return a;
}

/**
 * If the tournament is full, generate the whole bracket (round 1 seeded with
 * shuffled entries, later rounds empty), mark it live, notify participants,
 * and open a fresh tournament of the same type.
 */
export async function maybeStartTournament(
  tournamentId: number,
): Promise<boolean> {
  const started = await db.transaction(async (tx) => {
    const [t] = await tx
      .select()
      .from(tournamentsTable)
      .where(eq(tournamentsTable.id, tournamentId))
      .for("update");
    if (!t || t.status !== "open") return null;
    const entries = await tx
      .select()
      .from(tournamentEntriesTable)
      .where(eq(tournamentEntriesTable.tournamentId, tournamentId));
    if (entries.length < t.size) return null;

    const seeded = shuffle(entries);
    const rounds = Math.log2(t.size);
    for (let round = 1; round <= rounds; round++) {
      const games = t.size / 2 ** round;
      for (let pos = 0; pos < games; pos++) {
        await tx.insert(matchesTable).values({
          tournamentId,
          round,
          position: pos,
          entryA: round === 1 ? (seeded[pos * 2]?.id ?? null) : null,
          entryB: round === 1 ? (seeded[pos * 2 + 1]?.id ?? null) : null,
          // Round-1 matches are ready to play right away.
          seededAt: round === 1 ? new Date() : null,
        });
      }
    }
    // Paid tournaments: prize pool = 80% of collected entry fees.
    const prizePool =
      t.entryFee > 0 ? Math.floor(entries.length * t.entryFee * 0.8) : 0;
    await tx
      .update(tournamentsTable)
      .set({ status: "live", startedAt: new Date(), prizePool })
      .where(eq(tournamentsTable.id, tournamentId));
    // Count participation for every player behind every entry.
    const allPlayerIds = new Set<number>();
    for (const e of entries) {
      for (const pid of await entryPlayerIds(e.id, tx)) allPlayerIds.add(pid);
    }
    if (allPlayerIds.size > 0) {
      await tx
        .update(playersTable)
        .set({ participations: sql`${playersTable.participations} + 1` })
        .where(inArray(playersTable.id, [...allPlayerIds]));
    }
    // Open the next tournament of the same type automatically.
    await tx.insert(tournamentsTable).values({
      title: t.title,
      format: t.format,
      size: t.size,
      prize: t.prize,
      entryFee: t.entryFee,
    });
    return t;
  });

  if (!started) return false;
  logger.info({ tournamentId }, "tournament filled — bracket generated");
  void notifyTournamentPlayers(
    started,
    `🏆 Турнир «${started.title}» набран!\n\nСетка сформирована — открой приложение, чтобы увидеть своего соперника. Удачи!`,
  );
  return true;
}

/** Telegram-notify every player participating in a tournament. */
export async function notifyTournamentPlayers(
  t: Tournament,
  text: string,
): Promise<void> {
  const entries = await db
    .select()
    .from(tournamentEntriesTable)
    .where(eq(tournamentEntriesTable.tournamentId, t.id));
  const playerIds = new Set<number>();
  const teamIds = entries.map((e) => e.teamId).filter((x): x is number => !!x);
  for (const e of entries) if (e.playerId) playerIds.add(e.playerId);
  if (teamIds.length > 0) {
    const members = await db
      .select()
      .from(teamMembersTable)
      .where(inArray(teamMembersTable.teamId, teamIds));
    for (const m of members) playerIds.add(m.playerId);
  }
  if (playerIds.size === 0) return;
  const players = await db
    .select({ telegramId: playersTable.telegramId })
    .from(playersTable)
    .where(inArray(playersTable.id, [...playerIds]));
  for (const p of players) {
    await notifyPlayer(p.telegramId, text);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/**
 * Record a match winner and propagate to the next round. Returns error text
 * or null on success. Also bumps pass-task progress for both sides.
 */
export async function setMatchWinner(
  matchId: number,
  winnerEntryId: number,
  // Optional extra work executed inside the same transaction (e.g. saving
  // per-player match stats). If it throws, the whole result is rolled back.
  extra?: (tx: DbEx) => Promise<void>,
): Promise<string | null> {
  // Player ids to notify after commit: [nextOpponents, champions]
  let notifyAfter: { playerIds: number[]; text: string }[] = [];
  let championAnnounce = "";
  const err = await db.transaction(async (tx) => {
    const [m] = await tx
      .select()
      .from(matchesTable)
      .where(eq(matchesTable.id, matchId))
      .for("update");
    if (!m) return "Матч не найден";
    if (m.status === "done") return "Результат уже записан";
    if (m.entryA !== winnerEntryId && m.entryB !== winnerEntryId)
      return "Этот участник не играет в этом матче";
    if (!m.entryA || !m.entryB) return "Матч ещё не укомплектован";

    await tx
      .update(matchesTable)
      .set({ winnerEntry: winnerEntryId, status: "done" })
      .where(eq(matchesTable.id, matchId));

    const [t] = await tx
      .select()
      .from(tournamentsTable)
      .where(eq(tournamentsTable.id, m.tournamentId));
    if (!t) return "Турнир не найден";
    const loserEntryId = m.entryA === winnerEntryId ? m.entryB : m.entryA;
    const winnerPlayers = await entryPlayerIds(winnerEntryId, tx);
    const loserPlayers = await entryPlayerIds(loserEntryId, tx);

    // Per-match W/L and rating (ELO-lite: +25 win, -15 loss, floor 0).
    if (winnerPlayers.length > 0) {
      await tx
        .update(playersTable)
        .set({
          wins: sql`${playersTable.wins} + 1`,
          rating: sql`${playersTable.rating} + 25`,
        })
        .where(inArray(playersTable.id, winnerPlayers));
    }
    if (loserPlayers.length > 0) {
      await tx
        .update(playersTable)
        .set({
          losses: sql`${playersTable.losses} + 1`,
          rating: sql`greatest(0, ${playersTable.rating} - 15)`,
        })
        .where(inArray(playersTable.id, loserPlayers));
    }
    // Team stats for 5v5 entries.
    const [we] = await tx
      .select()
      .from(tournamentEntriesTable)
      .where(eq(tournamentEntriesTable.id, winnerEntryId));
    const [le] = await tx
      .select()
      .from(tournamentEntriesTable)
      .where(eq(tournamentEntriesTable.id, loserEntryId));
    if (we?.teamId) {
      await tx
        .update(teamsTable)
        .set({
          wins: sql`${teamsTable.wins} + 1`,
          played: sql`${teamsTable.played} + 1`,
          rating: sql`${teamsTable.rating} + 25`,
        })
        .where(eq(teamsTable.id, we.teamId));
    }
    if (le?.teamId) {
      await tx
        .update(teamsTable)
        .set({
          played: sql`${teamsTable.played} + 1`,
          rating: sql`greatest(0, ${teamsTable.rating} - 15)`,
        })
        .where(eq(teamsTable.id, le.teamId));
    }

    const rounds = Math.log2(t.size);
    if (m.round < rounds) {
      const nextPos = Math.floor(m.position / 2);
      const field = m.position % 2 === 0 ? "entryA" : "entryB";
      await tx
        .update(matchesTable)
        .set({ [field]: winnerEntryId })
        .where(
          and(
            eq(matchesTable.tournamentId, m.tournamentId),
            eq(matchesTable.round, m.round + 1),
            eq(matchesTable.position, nextPos),
          ),
        );
      // If the next match is now fully seeded, notify both sides.
      const [next] = await tx
        .select()
        .from(matchesTable)
        .where(
          and(
            eq(matchesTable.tournamentId, m.tournamentId),
            eq(matchesTable.round, m.round + 1),
            eq(matchesTable.position, nextPos),
          ),
        );
      if (next?.entryA && next.entryB) {
        // Both participants are now known — start the no-show clock.
        await tx
          .update(matchesTable)
          .set({ seededAt: new Date() })
          .where(eq(matchesTable.id, next.id));
        const labels = await entryLabels([next.entryA, next.entryB], tx);
        const a = labels.get(next.entryA)?.name ?? "—";
        const b = labels.get(next.entryB)?.name ?? "—";
        const sideA = await entryPlayerIds(next.entryA, tx);
        const sideB = await entryPlayerIds(next.entryB, tx);
        notifyAfter.push({
          playerIds: [...sideA, ...sideB],
          text: `⚔️ Турнир «${t.title}»: следующий матч — ${a} vs ${b}. Откройте приложение, чтобы увидеть сетку.`,
        });
      }
    } else {
      // Final decided — tournament finished. Champions get a win.
      await tx
        .update(tournamentsTable)
        .set({ status: "finished", finishedAt: new Date() })
        .where(eq(tournamentsTable.id, m.tournamentId));
      // Paid tournaments: split the prize pool between the champions
      // (whole for 1v1, evenly for 5v5), credited to balances in this tx.
      let prizeText = `Приз: ${t.prize}. Администрация свяжется с вами для выдачи.`;
      if (t.prizePool > 0 && winnerPlayers.length > 0) {
        const share = Math.floor(t.prizePool / winnerPlayers.length);
        if (share > 0) {
          await tx
            .update(playersTable)
            .set({ goldBalance: sql`${playersTable.goldBalance} + ${share}` })
            .where(inArray(playersTable.id, winnerPlayers));
          prizeText = `Призовой фонд ${t.prizePool} ₽ зачислен на баланс${winnerPlayers.length > 1 ? ` (по ${share} ₽ каждому)` : ""}!`;
        }
      }
      notifyAfter.push({
        playerIds: winnerPlayers,
        text: `🏆 Поздравляем! Вы победили в турнире «${t.title}»! ${prizeText}`,
      });
      // Public channel announcement (when TELEGRAM_CHANNEL_ID is set).
      const champLabel = (await entryLabels([winnerEntryId], tx)).get(winnerEntryId);
      championAnnounce = `🏆 Чемпион турнира «${t.title}» — ${champLabel?.name ?? "—"}! Поздравляем! 🎉`;
    }

    // Pass-task progress for everyone involved — inside the transaction so it
    // commits (or rolls back) together with the match result.
    for (const pid of [...winnerPlayers, ...loserPlayers])
      await bumpTask(pid, "play_match", 1, tx);
    for (const pid of winnerPlayers) await bumpTask(pid, "win_match", 1, tx);
    if (extra) await extra(tx);
    return null;
  });

  if (!err) {
    for (const n of notifyAfter) void notifyPlayerIds(n.playerIds, n.text);
    if (championAnnounce) void postToChannel(championAnnounce);
  }
  return err;
}

/**
 * Record a FACEIT match winner (no tournament / entry tables involved).
 * Applies ELO-lite rating delta (+25 win, −15 loss, floor 0) and bumps
 * pass tasks for both players inside a single serialisable transaction.
 */
export async function setFaceitMatchWinner(
  matchId: number,
  winnerPlayerId: number,
  loserPlayerId: number,
  extra?: (tx: DbEx) => Promise<void>,
): Promise<string | null> {
  return db.transaction(async (tx) => {
    const [m] = await tx
      .select()
      .from(matchesTable)
      .where(eq(matchesTable.id, matchId))
      .for("update");
    if (!m) return "Матч не найден";
    if (m.status === "done") return "Результат уже записан";

    await tx
      .update(matchesTable)
      .set({ winnerPlayerId, status: "done" })
      .where(eq(matchesTable.id, matchId));

    // Winner: +25 rating, +1 win
    await tx
      .update(playersTable)
      .set({
        wins: sql`${playersTable.wins} + 1`,
        rating: sql`${playersTable.rating} + 25`,
        participations: sql`${playersTable.participations} + 1`,
      })
      .where(eq(playersTable.id, winnerPlayerId));

    // Loser: −15 rating (floor 0), +1 loss
    await tx
      .update(playersTable)
      .set({
        losses: sql`${playersTable.losses} + 1`,
        rating: sql`GREATEST(0, ${playersTable.rating} - 15)`,
        participations: sql`${playersTable.participations} + 1`,
      })
      .where(eq(playersTable.id, loserPlayerId));

    await bumpTask(winnerPlayerId, "play_match", 1, tx);
    await bumpTask(winnerPlayerId, "win_match", 1, tx);
    await bumpTask(loserPlayerId, "play_match", 1, tx);

    if (extra) await extra(tx);
    return null;
  });
}

/** Telegram-notify a list of player ids (fire-and-forget). */
export async function notifyPlayerIds(
  playerIds: number[],
  text: string,
): Promise<void> {
  if (playerIds.length === 0) return;
  const players = await db
    .select({ telegramId: playersTable.telegramId })
    .from(playersTable)
    .where(inArray(playersTable.id, playerIds));
  for (const p of players) {
    await notifyPlayer(p.telegramId, text);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** Player ids behind an entry (1 for 1v1, team members for 5v5). */
export async function entryPlayerIds(
  entryId: number,
  dbc: DbEx = db,
): Promise<number[]> {
  const [e] = await dbc
    .select()
    .from(tournamentEntriesTable)
    .where(eq(tournamentEntriesTable.id, entryId));
  if (!e) return [];
  if (e.playerId) return [e.playerId];
  if (e.teamId) {
    const members = await dbc
      .select()
      .from(teamMembersTable)
      .where(eq(teamMembersTable.teamId, e.teamId));
    return members.map((m) => m.playerId);
  }
  return [];
}

/** Human label of an entry: nickname (1v1) or team name (5v5). */
export async function entryLabels(
  entryIds: number[],
  dbc: DbEx = db,
): Promise<Map<number, { name: string; avatar: string; verified: boolean }>> {
  const out = new Map<
    number,
    { name: string; avatar: string; verified: boolean }
  >();
  if (entryIds.length === 0) return out;
  const entries = await dbc
    .select()
    .from(tournamentEntriesTable)
    .where(inArray(tournamentEntriesTable.id, entryIds));
  const playerIds = entries
    .map((e) => e.playerId)
    .filter((x): x is number => !!x);
  const teamIds = entries.map((e) => e.teamId).filter((x): x is number => !!x);
  const players = playerIds.length
    ? await dbc
        .select()
        .from(playersTable)
        .where(inArray(playersTable.id, playerIds))
    : [];
  const teams = teamIds.length
    ? await dbc.select().from(teamsTable).where(inArray(teamsTable.id, teamIds))
    : [];
  const pById = new Map(players.map((p) => [p.id, p]));
  const tById = new Map(teams.map((t) => [t.id, t]));
  for (const e of entries) {
    if (e.playerId) {
      const p = pById.get(e.playerId);
      if (p)
        out.set(e.id, {
          name: p.gameNickname || p.username,
          avatar: p.avatar,
          verified: p.verified,
        });
    } else if (e.teamId) {
      const t = tById.get(e.teamId);
      if (t) out.set(e.id, { name: t.name, avatar: "", verified: false });
    }
  }
  return out;
}

/** Charge coins atomically; returns error text or null. */
export async function chargeCoins(
  playerId: number,
  amount: number,
): Promise<string | null> {
  return db.transaction(async (tx) => {
    const [p] = await tx
      .select()
      .from(playersTable)
      .where(eq(playersTable.id, playerId))
      .for("update");
    if (!p) return "Игрок не найден";
    if (p.goldBalance < amount) return "Недостаточно средств на балансе";
    await tx
      .update(playersTable)
      .set({ goldBalance: p.goldBalance - amount })
      .where(eq(playersTable.id, playerId));
    return null;
  });
}

/**
 * Atomic paid purchase: lock the player row, re-check entitlement inside the
 * transaction, deduct once, apply the state change and write the ledger — all
 * or nothing. Prevents double-charging on concurrent requests.
 */
export async function purchase(
  playerId: number,
  item: "verify" | "nickname" | "pass",
  price: number,
  checkAndApply: (
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    p: Player,
  ) => Promise<string | null>,
): Promise<string | null> {
  return db.transaction(async (tx) => {
    const [p] = await tx
      .select()
      .from(playersTable)
      .where(eq(playersTable.id, playerId))
      .for("update");
    if (!p) return "Игрок не найден";
    const err = await checkAndApply(tx, p);
    if (err) return err;
    if (p.goldBalance < price) return "Недостаточно средств на балансе";
    await tx
      .update(playersTable)
      .set({ goldBalance: round2(p.goldBalance - price) })
      .where(eq(playersTable.id, playerId));
    await tx.insert(arenaPurchasesTable).values({ playerId, item, price });
    return null;
  });
}
