import { Router, type IRouter } from "express";
import { eq, and, desc, asc, inArray, sql } from "drizzle-orm";
import { z } from "zod/v4";
import {
  db,
  playersTable,
  tournamentsTable,
  tournamentEntriesTable,
  matchesTable,
  teamsTable,
  teamMembersTable,
} from "@workspace/db";
import {
  isRegistered,
  bumpTask,
  maybeStartTournament,
  entryLabels,
} from "../lib/arena";

const router: IRouter = Router();

// List tournaments: open + live first, latest finished for history.
router.get("/tournaments", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const all = await db
    .select()
    .from(tournamentsTable)
    .orderBy(desc(tournamentsTable.id));
  const counts = await db
    .select({
      tournamentId: tournamentEntriesTable.tournamentId,
      n: sql<number>`count(*)::int`,
    })
    .from(tournamentEntriesTable)
    .groupBy(tournamentEntriesTable.tournamentId);
  const countBy = new Map(counts.map((c) => [c.tournamentId, c.n]));

  // Which tournaments the current player participates in (directly or team).
  const [myTeam] = await db
    .select()
    .from(teamMembersTable)
    .where(eq(teamMembersTable.playerId, player.id));
  const mine = await db
    .select({ tournamentId: tournamentEntriesTable.tournamentId })
    .from(tournamentEntriesTable)
    .where(
      myTeam
        ? sql`${tournamentEntriesTable.playerId} = ${player.id} OR ${tournamentEntriesTable.teamId} = ${myTeam.teamId}`
        : eq(tournamentEntriesTable.playerId, player.id),
    );
  const mySet = new Set(mine.map((m) => m.tournamentId));

  const visible = all.filter(
    (t) => t.status !== "finished" || mySet.has(t.id),
  );
  res.json({
    registered: isRegistered(player),
    tournaments: visible.map((t) => ({
      id: t.id,
      title: t.title,
      format: t.format,
      size: t.size,
      prize: t.prize,
      entryFee: t.entryFee,
      prizePool: t.prizePool,
      status: t.status,
      filled: countBy.get(t.id) ?? 0,
      joined: mySet.has(t.id),
    })),
  });
});

// Tournament detail: entries + bracket.
router.get("/tournaments/:id", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const id = Number(req.params["id"]);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Неверный турнир" });
    return;
  }
  const [t] = await db
    .select()
    .from(tournamentsTable)
    .where(eq(tournamentsTable.id, id));
  if (!t) {
    res.status(404).json({ error: "Турнир не найден" });
    return;
  }
  const entries = await db
    .select()
    .from(tournamentEntriesTable)
    .where(eq(tournamentEntriesTable.tournamentId, id));
  const labels = await entryLabels(entries.map((e) => e.id));
  const matches = await db
    .select()
    .from(matchesTable)
    .where(eq(matchesTable.tournamentId, id))
    .orderBy(asc(matchesTable.round), asc(matchesTable.position));

  const [myTeam] = await db
    .select()
    .from(teamMembersTable)
    .where(eq(teamMembersTable.playerId, player.id));
  const myEntry = entries.find(
    (e) =>
      e.playerId === player.id || (myTeam && e.teamId === myTeam.teamId),
  );

  res.json({
    id: t.id,
    title: t.title,
    format: t.format,
    size: t.size,
    prize: t.prize,
    entryFee: t.entryFee,
    prizePool: t.prizePool,
    status: t.status,
    joined: !!myEntry,
    myEntryId: myEntry?.id ?? null,
    entries: entries.map((e) => ({
      id: e.id,
      name: labels.get(e.id)?.name ?? "—",
      avatar: labels.get(e.id)?.avatar ?? "",
      verified: labels.get(e.id)?.verified ?? false,
    })),
    matches: matches.map((m) => ({
      id: m.id,
      round: m.round,
      position: m.position,
      entryA: m.entryA,
      entryB: m.entryB,
      winner: m.winnerEntry,
      status: m.status,
    })),
  });
});

// Join a tournament (1v1: yourself; 5v5: your full team, captain only).
router.post("/tournaments/:id/join", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  if (!isRegistered(player)) {
    res.status(400).json({ error: "Сначала пройдите регистрацию игрока" });
    return;
  }
  const id = Number(req.params["id"]);
  const err = await db.transaction(async (tx) => {
    const [t] = await tx
      .select()
      .from(tournamentsTable)
      .where(eq(tournamentsTable.id, id))
      .for("update");
    if (!t) return "Турнир не найден";
    if (t.status !== "open") return "Набор в этот турнир завершён";
    const entries = await tx
      .select()
      .from(tournamentEntriesTable)
      .where(eq(tournamentEntriesTable.tournamentId, id));
    if (entries.length >= t.size) return "Все места заняты";

    // Paid tournaments: the joining actor (player / team captain) pays the
    // entry fee inside this transaction (refunded on leave).
    const chargeFee = async (): Promise<string | null> => {
      if (t.entryFee <= 0) return null;
      const [p] = await tx
        .select()
        .from(playersTable)
        .where(eq(playersTable.id, player.id))
        .for("update");
      if (!p) return "Игрок не найден";
      if (p.goldBalance < t.entryFee)
        return `Недостаточно средств: взнос ${t.entryFee} ₽`;
      await tx
        .update(playersTable)
        .set({ goldBalance: p.goldBalance - t.entryFee })
        .where(eq(playersTable.id, player.id));
      return null;
    };

    if (t.format === "1v1") {
      if (entries.some((e) => e.playerId === player.id))
        return "Вы уже участвуете";
      const feeErr = await chargeFee();
      if (feeErr) return feeErr;
      await tx
        .insert(tournamentEntriesTable)
        .values({ tournamentId: id, playerId: player.id });
    } else {
      const [membership] = await tx
        .select()
        .from(teamMembersTable)
        .where(eq(teamMembersTable.playerId, player.id));
      if (!membership) return "Для 5v5 нужна команда — создайте её в профиле";
      const [team] = await tx
        .select()
        .from(teamsTable)
        .where(eq(teamsTable.id, membership.teamId));
      if (!team) return "Команда не найдена";
      if (team.captainId !== player.id)
        return "Записать команду может только капитан";
      const members = await tx
        .select()
        .from(teamMembersTable)
        .where(eq(teamMembersTable.teamId, team.id));
      if (members.length < 5)
        return `В команде ${members.length}/5 игроков — соберите полный состав`;
      if (entries.some((e) => e.teamId === team.id))
        return "Команда уже участвует";
      const feeErr = await chargeFee();
      if (feeErr) return feeErr;
      await tx
        .insert(tournamentEntriesTable)
        .values({ tournamentId: id, teamId: team.id });
    }
    return null;
  });
  if (err) {
    res.status(400).json({ error: err });
    return;
  }
  await bumpTask(player.id, "join_tournament");
  // Bracket is generated automatically the moment the tournament fills.
  await maybeStartTournament(id);
  res.json({ ok: true });
});

// Leave while registration is open.
router.post("/tournaments/:id/leave", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const id = Number(req.params["id"]);
  const err = await db.transaction(async (tx) => {
    const [t] = await tx
      .select()
      .from(tournamentsTable)
      .where(eq(tournamentsTable.id, id))
      .for("update");
    if (!t) return "Турнир не найден";
    if (t.status !== "open") return "Турнир уже начался — выйти нельзя";
    // A team entry may only be withdrawn by the team captain.
    const [membership] = await tx
      .select()
      .from(teamMembersTable)
      .innerJoin(teamsTable, eq(teamsTable.id, teamMembersTable.teamId))
      .where(eq(teamMembersTable.playerId, player.id));
    const captainTeamId =
      membership && membership.teams.captainId === player.id
        ? membership.teams.id
        : null;
    const deleted = await tx
      .delete(tournamentEntriesTable)
      .where(
        and(
          eq(tournamentEntriesTable.tournamentId, id),
          captainTeamId
            ? sql`(${tournamentEntriesTable.playerId} = ${player.id} OR ${tournamentEntriesTable.teamId} = ${captainTeamId})`
            : eq(tournamentEntriesTable.playerId, player.id),
        ),
      )
      .returning();
    if (
      deleted.length === 0 &&
      membership &&
      membership.teams.captainId !== player.id
    ) {
      const [teamEntry] = await tx
        .select()
        .from(tournamentEntriesTable)
        .where(
          and(
            eq(tournamentEntriesTable.tournamentId, id),
            eq(tournamentEntriesTable.teamId, membership.teams.id),
          ),
        );
      if (teamEntry) return "Снять команду с турнира может только капитан";
    }
    if (deleted.length === 0) return "Вы не участвуете в этом турнире";
    // Refund the entry fee to the leaving actor (player / team captain).
    if (t.entryFee > 0) {
      await tx
        .update(playersTable)
        .set({ goldBalance: sql`${playersTable.goldBalance} + ${t.entryFee}` })
        .where(eq(playersTable.id, player.id));
    }
    return null;
  });
  if (err) {
    res.status(400).json({ error: err });
    return;
  }
  res.json({ ok: true });
});

// ------------------------------------------------------------------ teams

const genCode = () =>
  Math.random().toString(36).slice(2, 8).toUpperCase();

router.get("/teams/my", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const [membership] = await db
    .select()
    .from(teamMembersTable)
    .where(eq(teamMembersTable.playerId, player.id));
  if (!membership) {
    res.json({ team: null });
    return;
  }
  const [team] = await db
    .select()
    .from(teamsTable)
    .where(eq(teamsTable.id, membership.teamId));
  if (!team) {
    res.json({ team: null });
    return;
  }
  const members = await db
    .select()
    .from(teamMembersTable)
    .where(eq(teamMembersTable.teamId, team.id));
  const players = await db
    .select()
    .from(playersTable)
    .where(
      inArray(
        playersTable.id,
        members.map((m) => m.playerId),
      ),
    );
  res.json({
    team: {
      id: team.id,
      name: team.name,
      inviteCode: team.inviteCode,
      captainId: team.captainId,
      isCaptain: team.captainId === player.id,
      members: players.map((p) => ({
        id: p.id,
        nickname: p.gameNickname || p.username,
        avatar: p.avatar,
        verified: p.verified,
        captain: p.id === team.captainId,
      })),
    },
  });
});

router.post("/teams", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  if (!isRegistered(player)) {
    res.status(400).json({ error: "Сначала пройдите регистрацию игрока" });
    return;
  }
  const name = z.string().trim().min(2).max(30).safeParse(req.body?.name);
  if (!name.success) {
    res.status(400).json({ error: "Название команды — 2–30 символов" });
    return;
  }
  const [existing] = await db
    .select()
    .from(teamMembersTable)
    .where(eq(teamMembersTable.playerId, player.id));
  if (existing) {
    res.status(400).json({ error: "Вы уже состоите в команде" });
    return;
  }
  const [team] = await db
    .insert(teamsTable)
    .values({ name: name.data, captainId: player.id, inviteCode: genCode() })
    .returning();
  await db
    .insert(teamMembersTable)
    .values({ teamId: team!.id, playerId: player.id });
  res.json({ ok: true, inviteCode: team!.inviteCode });
});

router.post("/teams/join", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  if (!isRegistered(player)) {
    res.status(400).json({ error: "Сначала пройдите регистрацию игрока" });
    return;
  }
  const code = z.string().trim().min(4).max(12).safeParse(req.body?.code);
  if (!code.success) {
    res.status(400).json({ error: "Неверный код приглашения" });
    return;
  }
  const err = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(teamMembersTable)
      .where(eq(teamMembersTable.playerId, player.id));
    if (existing) return "Вы уже состоите в команде";
    const [team] = await tx
      .select()
      .from(teamsTable)
      .where(eq(teamsTable.inviteCode, code.data.toUpperCase()))
      .for("update");
    if (!team) return "Команда с таким кодом не найдена";
    const members = await tx
      .select()
      .from(teamMembersTable)
      .where(eq(teamMembersTable.teamId, team.id));
    if (members.length >= 5) return "В команде уже 5 игроков";
    await tx
      .insert(teamMembersTable)
      .values({ teamId: team.id, playerId: player.id });
    return null;
  });
  if (err) {
    res.status(400).json({ error: err });
    return;
  }
  res.json({ ok: true });
});

router.post("/teams/leave", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const err = await db.transaction(async (tx) => {
    const [membership] = await tx
      .select()
      .from(teamMembersTable)
      .where(eq(teamMembersTable.playerId, player.id));
    if (!membership) return "Вы не состоите в команде";
    // Block leaving while the team is in an open/live tournament.
    const active = await tx
      .select({ id: tournamentEntriesTable.id })
      .from(tournamentEntriesTable)
      .innerJoin(
        tournamentsTable,
        eq(tournamentEntriesTable.tournamentId, tournamentsTable.id),
      )
      .where(
        and(
          eq(tournamentEntriesTable.teamId, membership.teamId),
          inArray(tournamentsTable.status, ["open", "live"]),
        ),
      );
    if (active.length > 0)
      return "Команда участвует в турнире — сначала выйдите из турнира";
    const [team] = await tx
      .select()
      .from(teamsTable)
      .where(eq(teamsTable.id, membership.teamId));
    await tx
      .delete(teamMembersTable)
      .where(eq(teamMembersTable.playerId, player.id));
    if (team && team.captainId === player.id) {
      // Captain leaving: promote the next member or dissolve the team.
      const [next] = await tx
        .select()
        .from(teamMembersTable)
        .where(eq(teamMembersTable.teamId, team.id));
      if (next) {
        await tx
          .update(teamsTable)
          .set({ captainId: next.playerId })
          .where(eq(teamsTable.id, team.id));
      } else {
        await tx.delete(teamsTable).where(eq(teamsTable.id, team.id));
      }
    }
    return null;
  });
  if (err) {
    res.status(400).json({ error: err });
    return;
  }
  res.json({ ok: true });
});

export default router;
