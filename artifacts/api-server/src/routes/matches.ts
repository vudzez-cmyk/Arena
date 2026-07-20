import { Router, type IRouter } from "express";
import { and, eq, asc, desc, inArray, sql } from "drizzle-orm";
import { z } from "zod/v4";
import {
  db,
  matchesTable,
  matchChecksTable,
  matchMessagesTable,
  matchStatsTable,
  tournamentsTable,
  playersTable,
  supportTicketsTable,
  supportMessagesTable,
} from "@workspace/db";
import {
  entryPlayerIds,
  entryLabels,
  setMatchWinner,
  notifyPlayerIds,
} from "../lib/arena";
import { notifyAdmins } from "../lib/notify";
import { parseResultScreenshot, validateCheckScreenshot } from "../lib/vision";
import { logger } from "../lib/logger";

const router: IRouter = Router();

const IMAGE_RE = /^data:image\/[a-z+.-]+;base64,/i;
const MAX_IMAGE = 1_500_000; // ~1.1 MB binary

type MatchCtx = {
  match: typeof matchesTable.$inferSelect;
  tournament: typeof tournamentsTable.$inferSelect;
  sideA: number[];
  sideB: number[];
  allPlayers: number[];
  myEntry: number | null;
};

async function loadMatchCtx(
  matchId: number,
  playerId: number,
): Promise<MatchCtx | null> {
  const [match] = await db
    .select()
    .from(matchesTable)
    .where(eq(matchesTable.id, matchId));
  if (!match || !match.entryA || !match.entryB) return null;
  const [tournament] = await db
    .select()
    .from(tournamentsTable)
    .where(eq(tournamentsTable.id, match.tournamentId));
  if (!tournament) return null;
  const sideA = await entryPlayerIds(match.entryA);
  const sideB = await entryPlayerIds(match.entryB);
  const myEntry = sideA.includes(playerId)
    ? match.entryA
    : sideB.includes(playerId)
      ? match.entryB
      : null;
  return {
    match,
    tournament,
    sideA,
    sideB,
    allPlayers: [...sideA, ...sideB],
    myEntry,
  };
}

// Match detail: opponents, anticheat readiness, my role.
router.get("/matches/:id", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const id = Number(req.params.id);
  const ctx = await loadMatchCtx(id, player.id);
  if (!ctx || !ctx.myEntry) {
    res.status(404).json({ error: "Матч не найден или вы не участник" });
    return;
  }
  const { match, tournament } = ctx;
  const labels = await entryLabels([match.entryA!, match.entryB!]);
  const checks = await db
    .select()
    .from(matchChecksTable)
    .where(eq(matchChecksTable.matchId, id));
  const byPlayer = new Map(checks.map((c) => [c.playerId, c]));
  const mine = byPlayer.get(player.id);
  // A side is "checked" when every player on it uploaded both screenshots.
  const sideReady = (ids: number[]) =>
    ids.length > 0 &&
    ids.every((pid) => {
      const c = byPlayer.get(pid);
      return !!c && c.ssImage !== "" && c.msImage !== "";
    });
  const readyA = sideReady(ctx.sideA);
  const readyB = sideReady(ctx.sideB);
  const entryOf = (eid: number) => {
    const l = labels.get(eid);
    return {
      id: eid,
      nickname: l?.name ?? "—",
      avatar: l?.avatar ?? "",
      verified: l?.verified ?? false,
    };
  };
  res.json({
    id: match.id,
    tournamentId: tournament.id,
    tournamentTitle: tournament.title,
    format: tournament.format,
    round: match.round,
    status: match.status,
    winnerEntry: match.winnerEntry,
    createdAt: match.createdAt.toISOString(),
    entryA: entryOf(match.entryA!),
    entryB: entryOf(match.entryB!),
    myEntry: ctx.myEntry,
    anticheat: {
      mySsSent: !!mine && mine.ssImage !== "",
      myMsSent: !!mine && mine.msImage !== "",
      sideAReady: readyA,
      sideBReady: readyB,
      ready: readyA && readyB,
    },
  });
});

// Anticheat screenshot upload (kind: ss | ms).
router.post("/matches/:id/checks", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const id = Number(req.params.id);
  const parsed = z
    .object({ kind: z.enum(["ss", "ms"]), image: z.string().max(MAX_IMAGE) })
    .safeParse(req.body);
  if (!parsed.success || !IMAGE_RE.test(parsed.data.image)) {
    res.status(400).json({ error: "Некорректное изображение" });
    return;
  }
  const ctx = await loadMatchCtx(id, player.id);
  if (!ctx || !ctx.myEntry) {
    res.status(404).json({ error: "Матч не найден или вы не участник" });
    return;
  }
  if (ctx.match.status === "done") {
    res.status(400).json({ error: "Матч уже завершён" });
    return;
  }
  // AI validation: reject images that are clearly not what is required
  // (fail-open when the model is unavailable or unsure).
  const check = await validateCheckScreenshot(parsed.data.kind, parsed.data.image);
  if (!check.valid) {
    res.status(400).json({
      error:
        parsed.data.kind === "ss"
          ? `Это не похоже на скриншот игры${check.reason ? `: ${check.reason}` : ""}. Загрузите скриншот из Standoff 2.`
          : `Это не похоже на скриншот процессов${check.reason ? `: ${check.reason}` : ""}. Загрузите скриншот менеджера процессов.`,
    });
    return;
  }
  const field =
    parsed.data.kind === "ss"
      ? { ssImage: parsed.data.image }
      : { msImage: parsed.data.image };
  // Snapshot readiness BEFORE this upload to notify only on the transition.
  const before = await db
    .select()
    .from(matchChecksTable)
    .where(eq(matchChecksTable.matchId, id));
  const beforeBy = new Map(before.map((c) => [c.playerId, c]));
  const isComplete = (c: { ssImage: string; msImage: string } | undefined) =>
    !!c && c.ssImage !== "" && c.msImage !== "";
  const wasReady = ctx.allPlayers.every((pid) => isComplete(beforeBy.get(pid)));
  await db
    .insert(matchChecksTable)
    .values({ matchId: id, playerId: player.id, ...field })
    .onConflictDoUpdate({
      target: [matchChecksTable.matchId, matchChecksTable.playerId],
      set: field,
    });
  // Notify both sides only when THIS upload completes the readiness.
  const checks = await db
    .select()
    .from(matchChecksTable)
    .where(eq(matchChecksTable.matchId, id));
  const byPlayer = new Map(checks.map((c) => [c.playerId, c]));
  const allReady = ctx.allPlayers.every((pid) => isComplete(byPlayer.get(pid)));
  if (allReady && !wasReady) {
    void notifyPlayerIds(
      ctx.allPlayers,
      `✅ Античит-проверка пройдена обеими сторонами. Матч #${id} (турнир «${ctx.tournament.title}») можно начинать!`,
    );
  }
  res.json({ ok: true });
});

// --- Private opponent chat ---

router.get("/matches/:id/chat", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const id = Number(req.params.id);
  const ctx = await loadMatchCtx(id, player.id);
  if (!ctx || !ctx.myEntry) {
    res.status(404).json({ error: "Матч не найден или вы не участник" });
    return;
  }
  const msgs = await db
    .select()
    .from(matchMessagesTable)
    .where(eq(matchMessagesTable.matchId, id))
    .orderBy(asc(matchMessagesTable.id))
    .limit(200);
  const pids = [...new Set(msgs.map((m) => m.playerId).filter((x): x is number => x !== null))];
  const players = pids.length
    ? await db
        .select({
          id: playersTable.id,
          nickname: playersTable.gameNickname,
          avatar: playersTable.avatar,
        })
        .from(playersTable)
        .where(inArray(playersTable.id, pids))
    : [];
  const byId = new Map(players.map((p) => [p.id, p]));
  res.json({
    messages: msgs.map((m) => ({
      id: m.id,
      playerId: m.playerId,
      nickname: m.playerId
        ? (byId.get(m.playerId)?.nickname ?? "Игрок")
        : "Администратор",
      avatar: m.playerId ? (byId.get(m.playerId)?.avatar ?? "") : "",
      mine: m.playerId === player.id,
      admin: m.playerId === null,
      text: m.text,
      image: m.image,
      createdAt: m.createdAt.toISOString(),
    })),
  });
});

router.post("/matches/:id/chat", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const id = Number(req.params.id);
  const parsed = z
    .object({
      text: z.string().max(2000).optional().default(""),
      image: z.string().max(MAX_IMAGE).optional().default(""),
    })
    .safeParse(req.body);
  if (
    !parsed.success ||
    (parsed.data.text.trim() === "" && parsed.data.image === "") ||
    (parsed.data.image !== "" && !IMAGE_RE.test(parsed.data.image))
  ) {
    res.status(400).json({ error: "Пустое или некорректное сообщение" });
    return;
  }
  const ctx = await loadMatchCtx(id, player.id);
  if (!ctx || !ctx.myEntry) {
    res.status(404).json({ error: "Матч не найден или вы не участник" });
    return;
  }
  await db.insert(matchMessagesTable).values({
    matchId: id,
    playerId: player.id,
    text: parsed.data.text.trim(),
    image: parsed.data.image,
  });
  res.json({ ok: true });
});

// Call an administrator into the match chat.
// In-memory per-match cooldown for the "call admin" button.
const adminCallAt = new Map<number, number>();
const ADMIN_CALL_COOLDOWN_MS = 2 * 60 * 1000;

router.post("/matches/:id/call-admin", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const id = Number(req.params.id);
  const ctx = await loadMatchCtx(id, player.id);
  if (!ctx || !ctx.myEntry) {
    res.status(404).json({ error: "Матч не найден или вы не участник" });
    return;
  }
  // Throttle admin calls per match (anti-spam).
  const last = adminCallAt.get(id) ?? 0;
  if (Date.now() - last < ADMIN_CALL_COOLDOWN_MS) {
    res.status(429).json({
      error: "Администратор уже вызван. Подождите пару минут.",
    });
    return;
  }
  adminCallAt.set(id, Date.now());
  const recent = await db
    .select()
    .from(matchMessagesTable)
    .where(eq(matchMessagesTable.matchId, id))
    .orderBy(desc(matchMessagesTable.id))
    .limit(10);
  const pids = [...new Set(recent.map((m) => m.playerId).filter((x): x is number => x !== null))];
  const names = pids.length
    ? await db
        .select({ id: playersTable.id, nickname: playersTable.gameNickname })
        .from(playersTable)
        .where(inArray(playersTable.id, pids))
    : [];
  const nameBy = new Map(names.map((n) => [n.id, n.nickname]));
  const history = recent
    .reverse()
    .map(
      (m) =>
        `${m.playerId ? (nameBy.get(m.playerId) ?? "Игрок") : "Админ"}: ${m.text || "[фото]"}`,
    )
    .join("\n");
  await db.insert(matchMessagesTable).values({
    matchId: id,
    playerId: null,
    text: "🛎 Администратор вызван. Ожидайте — он подключится к чату.",
  });
  void notifyAdmins(
    `🛎 SOS в матче #${id} (турнир «${ctx.tournament.title}»)\nВызвал: ${player.gameNickname || player.username}\n\nПоследние сообщения:\n${history || "—"}\n\nОтветить в чат матча: /m ${id} текст`,
  );
  res.json({ ok: true });
});

// Winner uploads the final score screenshot: AI parses it and closes the
// match automatically, or sends it to manual admin review.
router.post("/matches/:id/result", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const id = Number(req.params.id);
  const parsed = z
    .object({ image: z.string().max(MAX_IMAGE) })
    .safeParse(req.body);
  if (!parsed.success || !IMAGE_RE.test(parsed.data.image)) {
    res.status(400).json({ error: "Некорректное изображение" });
    return;
  }
  const ctx = await loadMatchCtx(id, player.id);
  if (!ctx || !ctx.myEntry) {
    res.status(404).json({ error: "Матч не найден или вы не участник" });
    return;
  }
  if (ctx.match.status === "done") {
    res.status(400).json({ error: "Матч уже завершён" });
    return;
  }
  // The match cannot be closed before both sides pass the anticheat check.
  const allChecks = await db
    .select()
    .from(matchChecksTable)
    .where(eq(matchChecksTable.matchId, id));
  const checkBy = new Map(allChecks.map((c) => [c.playerId, c]));
  const anticheatReady = ctx.allPlayers.every((pid) => {
    const c = checkBy.get(pid);
    return !!c && c.ssImage !== "" && c.msImage !== "";
  });
  if (!anticheatReady) {
    res
      .status(400)
      .json({ error: "Сначала обе стороны должны пройти античит-проверку" });
    return;
  }
  // Keep the screenshot in the chat for transparency.
  await db.insert(matchMessagesTable).values({
    matchId: id,
    playerId: player.id,
    text: "📸 Итоговый скриншот счёта",
    image: parsed.data.image,
  });

  const manualReview = async (reason: string) => {
    await db.insert(matchMessagesTable).values({
      matchId: id,
      playerId: null,
      text: "⏳ Результат отправлен на ручную проверку администраторам.",
    });
    void notifyAdmins(
      `📸 Матч #${id} (турнир «${ctx.tournament.title}») требует ручной проверки: ${reason}.\nСудейство: «🏆 Турниры» в меню.`,
    );
    res.json({ ok: true, auto: false });
  };

  // Auto mode only for 1v1 (per-player nicknames on the screenshot).
  if (ctx.tournament.format !== "1v1") {
    await manualReview("формат 5v5");
    return;
  }
  const sidePlayers = await db
    .select()
    .from(playersTable)
    .where(inArray(playersTable.id, ctx.allPlayers));
  const nicks = sidePlayers.map((p) => p.gameNickname).filter(Boolean);
  const result = await parseResultScreenshot(parsed.data.image, nicks);
  if (!result || !result.confident) {
    await manualReview("ИИ не уверен в результате");
    return;
  }
  const winner = sidePlayers.find(
    (p) => p.gameNickname.toLowerCase() === result.winnerNickname.toLowerCase(),
  );
  if (!winner) {
    await manualReview("не удалось сопоставить ник победителя");
    return;
  }
  const winnerEntry = ctx.sideA.includes(winner.id)
    ? ctx.match.entryA!
    : ctx.match.entryB!;
  // Winner + per-player stats + profile aggregates in ONE transaction:
  // if any part fails, the whole result rolls back.
  const err = await setMatchWinner(id, winnerEntry, async (tx) => {
    for (const p of sidePlayers) {
      const s = result.players.find(
        (x) => x.nickname.toLowerCase() === p.gameNickname.toLowerCase(),
      );
      if (!s) continue;
      const kills = Math.max(0, Math.round(s.kills || 0));
      const deaths = Math.max(0, Math.round(s.deaths || 0));
      const assists = Math.max(0, Math.round(s.assists || 0));
      const damage = Math.max(0, Math.round(s.damage || 0));
      const inserted = await tx
        .insert(matchStatsTable)
        .values({
          matchId: id,
          playerId: p.id,
          kills,
          deaths,
          assists,
          mvp: !!s.mvp,
          damage,
          won: p.id === winner.id,
        })
        .onConflictDoNothing()
        .returning({ id: matchStatsTable.id });
      if (inserted.length === 0) continue; // stats already recorded
      await tx
        .update(playersTable)
        .set({
          kills: sql`${playersTable.kills} + ${kills}`,
          deaths: sql`${playersTable.deaths} + ${deaths}`,
          assists: sql`${playersTable.assists} + ${assists}`,
        })
        .where(eq(playersTable.id, p.id));
    }
  });
  if (err) {
    res.status(400).json({ error: err });
    return;
  }
  await db.insert(matchMessagesTable).values({
    matchId: id,
    playerId: null,
    text: `🏁 Матч завершён автоматически. Победитель: ${winner.gameNickname}. Счёт: ${result.score || "—"}.`,
  });
  void notifyPlayerIds(
    ctx.allPlayers,
    `🏁 Матч #${id} завершён. Победитель: ${winner.gameNickname} (${result.score || "по скриншоту"}). Статистика записана в профиль.`,
  );
  logger.info({ matchId: id, winner: winner.id }, "match auto-closed by AI");
  res.json({ ok: true, auto: true });
});

// Dispute a finished match result: auto-creates a support ticket with the
// full match context (stats, chat history) for manual admin review.
router.post("/matches/:id/dispute", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const id = Number(req.params.id);
  const ctx = await loadMatchCtx(id, player.id);
  if (!ctx || !ctx.myEntry) {
    res.status(404).json({ error: "Матч не найден или вы не участник" });
    return;
  }
  if (ctx.match.status !== "done") {
    res.status(400).json({ error: "Матч ещё не завершён" });
    return;
  }
  // One dispute per player per match.
  const existing = await db
    .select({ id: supportTicketsTable.id })
    .from(supportTicketsTable)
    .where(
      and(
        eq(supportTicketsTable.playerId, player.id),
        eq(supportTicketsTable.matchId, id),
      ),
    );
  if (existing.length > 0) {
    res.status(400).json({ error: "Вы уже оспорили этот матч" });
    return;
  }
  const comment = z
    .object({ text: z.string().max(2000).optional() })
    .safeParse(req.body);
  const userText = comment.success ? (comment.data.text ?? "").trim() : "";

  // Collect the match context for the admins.
  const stats = await db
    .select()
    .from(matchStatsTable)
    .where(eq(matchStatsTable.matchId, id));
  const statPids = [...new Set(stats.map((s) => s.playerId))];
  const statPlayers = statPids.length
    ? await db
        .select({ id: playersTable.id, nickname: playersTable.gameNickname })
        .from(playersTable)
        .where(inArray(playersTable.id, statPids))
    : [];
  const nameBy = new Map(statPlayers.map((p) => [p.id, p.nickname]));
  const statsText = stats
    .map(
      (s) =>
        `${nameBy.get(s.playerId) ?? s.playerId}: ${s.kills}/${s.deaths}/${s.assists}` +
        `${s.mvp ? " MVP" : ""}, урон ${s.damage}, ${s.won ? "победа" : "поражение"}`,
    )
    .join("\n");
  const labels = await entryLabels(
    [ctx.match.entryA!, ctx.match.entryB!].filter((x): x is number => !!x),
  );
  const winnerName = ctx.match.winnerEntry
    ? (labels.get(ctx.match.winnerEntry)?.name ?? "—")
    : "—";
  const body =
    `[Спор по матчу #${id}] Турнир «${ctx.tournament.title}», раунд ${ctx.match.round}.\n` +
    `Записанный победитель: ${winnerName}.\n` +
    (statsText ? `Статистика:\n${statsText}\n` : "Статистика не записана.\n") +
    (userText ? `Комментарий игрока: ${userText}` : "Без комментария.");

  // Ticket + first message atomically; unique partial index on
  // (player_id, match_id) guards concurrent double-dispute.
  const ticket = await db.transaction(async (tx) => {
    const [t] = await tx
      .insert(supportTicketsTable)
      .values({ playerId: player.id, category: "Проблема с матчем", matchId: id })
      .onConflictDoNothing()
      .returning();
    if (!t) return null;
    await tx
      .insert(supportMessagesTable)
      .values({ ticketId: t.id, fromAdmin: false, text: body });
    return t;
  });
  if (!ticket) {
    res.status(400).json({ error: "Вы уже оспорили этот матч" });
    return;
  }

  // Admin notification with recent chat history and screenshots hint.
  const recent = await db
    .select()
    .from(matchMessagesTable)
    .where(eq(matchMessagesTable.matchId, id))
    .orderBy(desc(matchMessagesTable.id))
    .limit(10);
  const history = recent
    .reverse()
    .map((m) => `${m.playerId === null ? "Админ" : nameBy.get(m.playerId) ?? "Игрок"}: ${m.text || "[фото]"}`)
    .join("\n");
  void notifyAdmins(
    `⚖️ ОСПОРЕН РЕЗУЛЬТАТ матча #${id} («${ctx.tournament.title}») игроком ${player.gameNickname}.\n` +
      `Обращение #${ticket!.id}.\n${body}\n\n` +
      (history ? `Последние сообщения чата:\n${history}\n\n` : "") +
      `Итоговый скриншот — в чате матча. Ответить: /t ${ticket!.id} текст. ` +
      `Пересудить матч: раздел «Турниры» в меню бота.`,
  );
  res.json({ ok: true, id: ticket!.id });
});

// My match history (last 20 matches with stats).
router.get("/me/matches", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const rows = await db
    .select()
    .from(matchStatsTable)
    .where(eq(matchStatsTable.playerId, player.id))
    .orderBy(desc(matchStatsTable.id))
    .limit(20);
  res.json({
    matches: rows.map((r) => ({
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

// The player's active matches (pending, fully seeded, in live tournaments).
router.get("/me/active-matches", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  // Entries the player belongs to (direct or via team).
  const result = await db.execute(sql`
    SELECT m.id, m.tournament_id, m.round, m.entry_a, m.entry_b, t.title
    FROM matches m
    JOIN tournaments t ON t.id = m.tournament_id AND t.status = 'live'
    WHERE m.status = 'pending' AND m.entry_a IS NOT NULL AND m.entry_b IS NOT NULL
      AND (m.entry_a IN (SELECT e.id FROM tournament_entries e
             LEFT JOIN team_members tm ON tm.team_id = e.team_id
             WHERE e.player_id = ${player.id} OR tm.player_id = ${player.id})
        OR m.entry_b IN (SELECT e.id FROM tournament_entries e
             LEFT JOIN team_members tm ON tm.team_id = e.team_id
             WHERE e.player_id = ${player.id} OR tm.player_id = ${player.id}))
    ORDER BY m.id DESC`);
  type Row = {
    id: number;
    tournament_id: number;
    round: number;
    entry_a: number;
    entry_b: number;
    title: string;
  };
  const arr = (result as unknown as { rows: Row[] }).rows ?? [];
  const entryIds = new Set<number>();
  for (const r of arr) {
    entryIds.add(r.entry_a);
    entryIds.add(r.entry_b);
  }
  const labels = await entryLabels([...entryIds]);
  res.json({
    matches: arr.map((r) => ({
      id: r.id,
      tournamentId: r.tournament_id,
      tournamentTitle: r.title,
      round: r.round,
      opponentA: labels.get(r.entry_a)?.name ?? "—",
      opponentB: labels.get(r.entry_b)?.name ?? "—",
    })),
  });
});

export default router;
