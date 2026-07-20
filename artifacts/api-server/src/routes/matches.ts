import { Router, type IRouter } from "express";
import { and, eq, asc, desc, inArray, or, sql } from "drizzle-orm";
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
  setFaceitMatchWinner,
  notifyPlayerIds,
} from "../lib/arena";
import { notifyAdmins } from "../lib/notify";
import { parseResultScreenshot, validateCheckScreenshot } from "../lib/ocr";
import { logger } from "../lib/logger";

const router: IRouter = Router();

const IMAGE_RE = /^data:image\/[a-z+.-]+;base64,/i;
const MAX_IMAGE = 1_500_000; // ~1.1 MB binary

type MatchCtx = {
  match: typeof matchesTable.$inferSelect;
  sideA: number[]; // player IDs
  sideB: number[]; // player IDs
  allPlayers: number[];
  /** Tournament entry ID for tournament matches; null for FACEIT. */
  myEntry: number | null;
  isFaceit: boolean;
  /** Human-readable context for notifications. */
  label: string;
};

async function loadMatchCtx(
  matchId: number,
  playerId: number,
): Promise<MatchCtx | null> {
  const [match] = await db
    .select()
    .from(matchesTable)
    .where(eq(matchesTable.id, matchId));
  if (!match) return null;

  const isFaceit = match.matchType === "faceit" || !match.tournamentId;

  if (isFaceit) {
    if (!match.playerAId || !match.playerBId) return null;
    const sideA = [match.playerAId];
    const sideB = [match.playerBId];
    if (!sideA.includes(playerId) && !sideB.includes(playerId)) return null;
    return {
      match,
      sideA,
      sideB,
      allPlayers: [match.playerAId, match.playerBId],
      myEntry: null,
      isFaceit: true,
      label: `Матч #${matchId}`,
    };
  }

  // Legacy tournament bracket path
  if (!match.entryA || !match.entryB || !match.tournamentId) return null;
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
  if (myEntry === null) return null;
  return {
    match,
    sideA,
    sideB,
    allPlayers: [...sideA, ...sideB],
    myEntry,
    isFaceit: false,
    label: `Турнир «${tournament.title}»`,
  };
}

// ─── Match detail ──────────────────────────────────────────────────────────

router.get("/matches/:id", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const id = Number(req.params.id);
  const ctx = await loadMatchCtx(id, player.id);
  if (!ctx) {
    res.status(404).json({ error: "Матч не найден или вы не участник" });
    return;
  }
  const { match } = ctx;

  const checks = await db
    .select()
    .from(matchChecksTable)
    .where(eq(matchChecksTable.matchId, id));
  const byPlayer = new Map(checks.map((c) => [c.playerId, c]));
  const mine = byPlayer.get(player.id);
  const sideReady = (ids: number[]) =>
    ids.length > 0 &&
    ids.every((pid) => {
      const c = byPlayer.get(pid);
      return !!c && c.ssImage !== "" && c.msImage !== "";
    });
  const anticheat = {
    mySsSent: !!mine && mine.ssImage !== "",
    myMsSent: !!mine && mine.msImage !== "",
    sideAReady: sideReady(ctx.sideA),
    sideBReady: sideReady(ctx.sideB),
    ready: sideReady(ctx.sideA) && sideReady(ctx.sideB),
  };

  if (ctx.isFaceit) {
    const players = await db
      .select({
        id: playersTable.id,
        nickname: playersTable.gameNickname,
        avatar: playersTable.avatar,
        verified: playersTable.verified,
      })
      .from(playersTable)
      .where(inArray(playersTable.id, ctx.allPlayers));
    const byId = new Map(players.map((p) => [p.id, p]));
    const pA = byId.get(match.playerAId!);
    const pB = byId.get(match.playerBId!);
    res.json({
      id: match.id,
      tournamentId: null,
      tournamentTitle: "FACEIT 1v1",
      format: "1v1",
      round: 1,
      status: match.status,
      // For FACEIT: winnerEntry == winnerPlayerId so frontend comparisons work.
      winnerEntry: match.winnerPlayerId ?? null,
      createdAt: match.createdAt.toISOString(),
      entryA: {
        id: match.playerAId,
        nickname: pA?.nickname ?? "—",
        avatar: pA?.avatar ?? "",
        verified: pA?.verified ?? false,
      },
      entryB: {
        id: match.playerBId,
        nickname: pB?.nickname ?? "—",
        avatar: pB?.avatar ?? "",
        verified: pB?.verified ?? false,
      },
      // myEntry == player.id so the match page can compare entryA.id / entryB.id
      myEntry: player.id,
      anticheat,
    });
    return;
  }

  // Tournament path
  const labels = await entryLabels([match.entryA!, match.entryB!]);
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
    tournamentId: match.tournamentId,
    tournamentTitle: ctx.label.replace(/^Турнир «/, "").replace(/»$/, ""),
    format: "1v1",
    round: match.round,
    status: match.status,
    winnerEntry: match.winnerEntry,
    createdAt: match.createdAt.toISOString(),
    entryA: entryOf(match.entryA!),
    entryB: entryOf(match.entryB!),
    myEntry: ctx.myEntry,
    anticheat,
  });
});

// ─── Anticheat screenshot upload ───────────────────────────────────────────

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
  if (!ctx) {
    res.status(404).json({ error: "Матч не найден или вы не участник" });
    return;
  }
  if (ctx.match.status === "done") {
    res.status(400).json({ error: "Матч уже завершён" });
    return;
  }
  const check = await validateCheckScreenshot(
    parsed.data.kind,
    parsed.data.image,
  );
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

  const before = await db
    .select()
    .from(matchChecksTable)
    .where(eq(matchChecksTable.matchId, id));
  const beforeBy = new Map(before.map((c) => [c.playerId, c]));
  const isComplete = (c: { ssImage: string; msImage: string } | undefined) =>
    !!c && c.ssImage !== "" && c.msImage !== "";
  const wasReady = ctx.allPlayers.every((pid) =>
    isComplete(beforeBy.get(pid)),
  );

  await db
    .insert(matchChecksTable)
    .values({ matchId: id, playerId: player.id, ...field })
    .onConflictDoUpdate({
      target: [matchChecksTable.matchId, matchChecksTable.playerId],
      set: field,
    });

  const checks = await db
    .select()
    .from(matchChecksTable)
    .where(eq(matchChecksTable.matchId, id));
  const byPlayer = new Map(checks.map((c) => [c.playerId, c]));
  const allReady = ctx.allPlayers.every((pid) =>
    isComplete(byPlayer.get(pid)),
  );
  if (allReady && !wasReady) {
    void notifyPlayerIds(
      ctx.allPlayers,
      `✅ Античит-проверка пройдена обеими сторонами. ${ctx.label} можно начинать!`,
    );
  }
  res.json({ ok: true });
});

// ─── Private opponent chat ─────────────────────────────────────────────────

router.get("/matches/:id/chat", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const id = Number(req.params.id);
  const ctx = await loadMatchCtx(id, player.id);
  if (!ctx) {
    res.status(404).json({ error: "Матч не найден или вы не участник" });
    return;
  }
  const msgs = await db
    .select()
    .from(matchMessagesTable)
    .where(eq(matchMessagesTable.matchId, id))
    .orderBy(asc(matchMessagesTable.id))
    .limit(200);
  const pids = [
    ...new Set(
      msgs.map((m) => m.playerId).filter((x): x is number => x !== null),
    ),
  ];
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
  if (!ctx) {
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

// ─── Call admin ────────────────────────────────────────────────────────────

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
  if (!ctx) {
    res.status(404).json({ error: "Матч не найден или вы не участник" });
    return;
  }
  const last = adminCallAt.get(id) ?? 0;
  if (Date.now() - last < ADMIN_CALL_COOLDOWN_MS) {
    res
      .status(429)
      .json({ error: "Администратор уже вызван. Подождите пару минут." });
    return;
  }
  adminCallAt.set(id, Date.now());

  const recent = await db
    .select()
    .from(matchMessagesTable)
    .where(eq(matchMessagesTable.matchId, id))
    .orderBy(desc(matchMessagesTable.id))
    .limit(10);
  const pids = [
    ...new Set(
      recent.map((m) => m.playerId).filter((x): x is number => x !== null),
    ),
  ];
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
    `🛎 SOS — ${ctx.label}\nВызвал: ${player.gameNickname || player.username}\n\nПоследние сообщения:\n${history || "—"}\n\nОтветить в чат матча: /m ${id} текст`,
  );
  res.json({ ok: true });
});

// ─── Submit final result screenshot (OCR auto-close) ──────────────────────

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
  if (!ctx) {
    res.status(404).json({ error: "Матч не найден или вы не участник" });
    return;
  }
  if (ctx.match.status === "done") {
    res.status(400).json({ error: "Матч уже завершён" });
    return;
  }

  // Anticheat must be complete before result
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

  // Store screenshot in match chat for transparency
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
      `📸 ${ctx.label} требует ручной проверки: ${reason}.\nСудейство: меню бота.`,
    );
    res.json({ ok: true, auto: false });
  };

  // Load the players on each side for OCR nickname matching
  const sidePlayers = await db
    .select()
    .from(playersTable)
    .where(inArray(playersTable.id, ctx.allPlayers));
  const nicks = sidePlayers.map((p) => p.gameNickname).filter(Boolean);

  const result = await parseResultScreenshot(parsed.data.image, nicks);
  if (!result || !result.confident) {
    await manualReview("OCR не смог уверенно распознать результат");
    return;
  }

  const winner = sidePlayers.find(
    (p) =>
      p.gameNickname.toLowerCase() === result.winnerNickname.toLowerCase(),
  );
  if (!winner) {
    await manualReview("не удалось сопоставить ник победителя");
    return;
  }

  // ── FACEIT match ────────────────────────────────────────────────────────
  if (ctx.isFaceit) {
    const loser = sidePlayers.find((p) => p.id !== winner.id);
    if (!loser) {
      await manualReview("не найден проигравший игрок");
      return;
    }

    const err = await setFaceitMatchWinner(
      id,
      winner.id,
      loser.id,
      async (tx) => {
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
          if (inserted.length === 0) continue;
          await tx
            .update(playersTable)
            .set({
              kills: sql`${playersTable.kills} + ${kills}`,
              deaths: sql`${playersTable.deaths} + ${deaths}`,
              assists: sql`${playersTable.assists} + ${assists}`,
            })
            .where(eq(playersTable.id, p.id));
        }
      },
    );

    if (err) {
      res.status(400).json({ error: err });
      return;
    }
    await db.insert(matchMessagesTable).values({
      matchId: id,
      playerId: null,
      text: `🏁 Матч завершён. Победитель: ${winner.gameNickname}. Счёт: ${result.score || "—"}.`,
    });
    void notifyPlayerIds(
      ctx.allPlayers,
      `🏁 Матч #${id} завершён. Победитель: ${winner.gameNickname} (${result.score || "по скриншоту"}).`,
    );
    logger.info({ matchId: id, winner: winner.id }, "FACEIT match auto-closed by OCR");
    res.json({ ok: true, auto: true });
    return;
  }

  // ── Legacy tournament match ─────────────────────────────────────────────
  const winnerEntry = ctx.sideA.includes(winner.id)
    ? ctx.match.entryA!
    : ctx.match.entryB!;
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
      if (inserted.length === 0) continue;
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
  logger.info({ matchId: id, winner: winner.id }, "tournament match auto-closed by OCR");
  res.json({ ok: true, auto: true });
});

// ─── Dispute a finished match ──────────────────────────────────────────────

router.post("/matches/:id/dispute", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const id = Number(req.params.id);
  const ctx = await loadMatchCtx(id, player.id);
  if (!ctx) {
    res.status(404).json({ error: "Матч не найден или вы не участник" });
    return;
  }
  if (ctx.match.status !== "done") {
    res.status(400).json({ error: "Матч ещё не завершён" });
    return;
  }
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

  // Determine winner label for the dispute body
  let winnerName = "—";
  if (ctx.isFaceit && ctx.match.winnerPlayerId) {
    const [wp] = await db
      .select({ nickname: playersTable.gameNickname })
      .from(playersTable)
      .where(eq(playersTable.id, ctx.match.winnerPlayerId));
    winnerName = wp?.nickname ?? String(ctx.match.winnerPlayerId);
  } else if (!ctx.isFaceit && ctx.match.winnerEntry) {
    const labels = await entryLabels(
      [ctx.match.entryA!, ctx.match.entryB!].filter((x): x is number => !!x),
    );
    winnerName = labels.get(ctx.match.winnerEntry)?.name ?? "—";
  }

  const body =
    `[Спор по матчу #${id}] ${ctx.label}.\n` +
    `Записанный победитель: ${winnerName}.\n` +
    (statsText ? `Статистика:\n${statsText}\n` : "Статистика не записана.\n") +
    (userText ? `Комментарий игрока: ${userText}` : "Без комментария.");

  const ticket = await db.transaction(async (tx) => {
    const [t] = await tx
      .insert(supportTicketsTable)
      .values({
        playerId: player.id,
        category: "Проблема с матчем",
        matchId: id,
      })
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

  const recent = await db
    .select()
    .from(matchMessagesTable)
    .where(eq(matchMessagesTable.matchId, id))
    .orderBy(desc(matchMessagesTable.id))
    .limit(10);
  const history = recent
    .reverse()
    .map(
      (m) =>
        `${m.playerId === null ? "Админ" : nameBy.get(m.playerId!) ?? "Игрок"}: ${m.text || "[фото]"}`,
    )
    .join("\n");
  void notifyAdmins(
    `⚖️ ОСПОРЕН РЕЗУЛЬТАТ ${ctx.label} игроком ${player.gameNickname}.\n` +
      `Обращение #${ticket!.id}.\n${body}\n\n` +
      (history ? `Последние сообщения чата:\n${history}\n\n` : "") +
      `Итоговый скриншот — в чате матча. Ответить: /t ${ticket!.id} текст.`,
  );
  res.json({ ok: true, id: ticket!.id });
});

// ─── Match history ─────────────────────────────────────────────────────────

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
      kd:
        r.deaths === 0
          ? r.kills
          : Math.round((r.kills / r.deaths) * 100) / 100,
      createdAt: r.createdAt.toISOString(),
    })),
  });
});

// ─── Active FACEIT matches ─────────────────────────────────────────────────

router.get("/me/active-matches", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }

  const matches = await db
    .select()
    .from(matchesTable)
    .where(
      and(
        eq(matchesTable.status, "pending"),
        or(
          eq(matchesTable.playerAId, player.id),
          eq(matchesTable.playerBId, player.id),
        ),
      ),
    )
    .orderBy(desc(matchesTable.id))
    .limit(10);

  if (matches.length === 0) {
    res.json({ matches: [] });
    return;
  }

  const opponentIds = matches.map((m) =>
    m.playerAId === player.id ? m.playerBId! : m.playerAId!,
  );
  const opponents = await db
    .select({ id: playersTable.id, nickname: playersTable.gameNickname })
    .from(playersTable)
    .where(inArray(playersTable.id, opponentIds));
  const oppById = new Map(opponents.map((p) => [p.id, p]));

  res.json({
    matches: matches.map((m) => {
      const oppId =
        m.playerAId === player.id ? m.playerBId! : m.playerAId!;
      const opp = oppById.get(oppId);
      return {
        id: m.id,
        tournamentId: null,
        tournamentTitle: "FACEIT 1v1",
        round: 1,
        opponentA: opp?.nickname ?? "—",
        opponentB: "",
      };
    }),
  });
});

export default router;
