import { Router, type IRouter } from "express";
import { eq, and, asc } from "drizzle-orm";
import { z } from "zod/v4";
import {
  db,
  playersTable,
  passTasksTable,
  passProgressTable,
  arenaPurchasesTable,
} from "@workspace/db";
import { PRICES, round2, bumpTask, purchase } from "../lib/arena";

const router: IRouter = Router();

const nick = z.string().trim().min(2).max(24);
const RegisterBody = z.object({
  gameId: z.string().trim().min(3).max(20).regex(/^\d+$/, "ID — только цифры"),
  nickname: nick,
  // Data-URL (compressed client-side) or https URL; optional.
  avatar: z.string().max(400_000).optional().default(""),
});

const avatarOk = (a: string) =>
  a === "" || a.startsWith("data:image/") || a.startsWith("https://");

// Registration: game ID + nickname + avatar. Free; required to join arenas.
router.post("/arena/register", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const parsed = RegisterBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Проверьте данные: игровой ID (цифры) и ник (2–24 символа)" });
    return;
  }
  const { gameId, nickname, avatar } = parsed.data;
  if (!avatarOk(avatar)) {
    res.status(400).json({ error: "Некорректная аватарка" });
    return;
  }
  if (player.gameId && player.gameNickname) {
    res.status(400).json({ error: "Вы уже зарегистрированы" });
    return;
  }
  await db
    .update(playersTable)
    .set({
      gameId,
      gameNickname: nickname,
      ...(avatar ? { avatar } : {}),
    })
    .where(eq(playersTable.id, player.id));
  res.json({ ok: true });
});

// Update avatar (free).
router.post("/arena/avatar", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const avatar = z.string().max(400_000).safeParse(req.body?.avatar);
  if (!avatar.success || !avatarOk(avatar.data) || avatar.data === "") {
    res.status(400).json({ error: "Некорректная аватарка" });
    return;
  }
  await db
    .update(playersTable)
    .set({ avatar: avatar.data })
    .where(eq(playersTable.id, player.id));
  res.json({ ok: true });
});

// Self-reported stats (K/D).
router.post("/arena/stats", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const parsed = z
    .object({
      kd: z.number().min(0).max(99).optional(),
      favoriteGame: z.string().max(60).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success || (parsed.data.kd === undefined && parsed.data.favoriteGame === undefined)) {
    res.status(400).json({ error: "Некорректные данные" });
    return;
  }
  const set: Record<string, unknown> = {};
  if (parsed.data.kd !== undefined) set["kd"] = round2(parsed.data.kd);
  if (parsed.data.favoriteGame !== undefined)
    set["favoriteGame"] = parsed.data.favoriteGame.trim();
  await db
    .update(playersTable)
    .set(set)
    .where(eq(playersTable.id, player.id));
  res.json({ ok: true });
});

// Paid nickname change.
router.post("/arena/nickname", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const parsed = nick.safeParse(req.body?.nickname);
  if (!parsed.success) {
    res.status(400).json({ error: "Ник — от 2 до 24 символов" });
    return;
  }
  if (!player.gameNickname) {
    res.status(400).json({ error: "Сначала зарегистрируйтесь" });
    return;
  }
  if (parsed.data === player.gameNickname) {
    res.status(400).json({ error: "Это ваш текущий ник" });
    return;
  }
  const err = await purchase(
    player.id,
    "nickname",
    PRICES.nickname,
    async (tx, p) => {
      if (!p.gameNickname) return "Сначала зарегистрируйтесь";
      if (p.gameNickname === parsed.data) return "Это ваш текущий ник";
      await tx
        .update(playersTable)
        .set({ gameNickname: parsed.data })
        .where(eq(playersTable.id, p.id));
      return null;
    },
  );
  if (err) {
    res.status(400).json({ error: err });
    return;
  }
  res.json({ ok: true });
});

// Buy verified badge (галочка).
router.post("/arena/verify", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  if (player.verified) {
    res.status(400).json({ error: "Галочка уже куплена" });
    return;
  }
  const err = await purchase(player.id, "verify", PRICES.verify, async (tx, p) => {
    if (p.verified) return "Галочка уже куплена";
    await tx
      .update(playersTable)
      .set({ verified: true })
      .where(eq(playersTable.id, p.id));
    return null;
  });
  if (err) {
    res.status(400).json({ error: err });
    return;
  }
  res.json({ ok: true });
});

// ------------------------------------------------------------- arena pass

// Tasks + progress. Free tasks are available to everyone; premium tasks
// unlock with the paid pass.
router.get("/arena/pass", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  // Referral-based tasks track live referral count.
  const tasks = await db
    .select()
    .from(passTasksTable)
    .orderBy(asc(passTasksTable.sort));
  const progress = await db
    .select()
    .from(passProgressTable)
    .where(eq(passProgressTable.playerId, player.id));
  const byTask = new Map(progress.map((p) => [p.taskId, p]));
  res.json({
    premium: player.passPremium,
    price: PRICES.pass,
    tasks: tasks.map((t) => {
      const pr = byTask.get(t.id);
      const raw =
        t.kind === "invite_friend" ? player.referralCount : (pr?.progress ?? 0);
      return {
        id: t.id,
        title: t.title,
        kind: t.kind,
        goal: t.goal,
        rewardCoins: t.rewardCoins,
        premium: t.premium,
        progress: Math.min(raw, t.goal),
        claimed: pr?.claimed ?? false,
        locked: t.premium && !player.passPremium,
      };
    }),
  });
});

router.post("/arena/pass/buy", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  if (player.passPremium) {
    res.status(400).json({ error: "Пропуск уже куплен" });
    return;
  }
  const err = await purchase(player.id, "pass", PRICES.pass, async (tx, p) => {
    if (p.passPremium) return "Пропуск уже куплен";
    await tx
      .update(playersTable)
      .set({ passPremium: true })
      .where(eq(playersTable.id, p.id));
    return null;
  });
  if (err) {
    res.status(400).json({ error: err });
    return;
  }
  res.json({ ok: true });
});

// Claim a completed task's reward.
router.post("/arena/pass/claim", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const taskId = z.number().int().positive().safeParse(req.body?.taskId);
  if (!taskId.success) {
    res.status(400).json({ error: "Неверное задание" });
    return;
  }
  const result = await db.transaction(async (tx) => {
    const [t] = await tx
      .select()
      .from(passTasksTable)
      .where(eq(passTasksTable.id, taskId.data));
    if (!t) return "Задание не найдено";
    if (t.premium && !player.passPremium)
      return "Это задание доступно с Арена-пропуском";
    const [existing] = await tx
      .select()
      .from(passProgressTable)
      .where(
        and(
          eq(passProgressTable.playerId, player.id),
          eq(passProgressTable.taskId, t.id),
        ),
      )
      .for("update");
    if (existing?.claimed) return "Награда уже получена";
    const progress =
      t.kind === "invite_friend"
        ? player.referralCount
        : (existing?.progress ?? 0);
    if (progress < t.goal) return "Задание ещё не выполнено";
    // Mark claimed (insert row if it never existed, e.g. referral tasks).
    if (existing) {
      await tx
        .update(passProgressTable)
        .set({ claimed: true })
        .where(
          and(
            eq(passProgressTable.playerId, player.id),
            eq(passProgressTable.taskId, t.id),
          ),
        );
    } else {
      await tx.insert(passProgressTable).values({
        playerId: player.id,
        taskId: t.id,
        progress: t.goal,
        claimed: true,
      });
    }
    const [p] = await tx
      .select()
      .from(playersTable)
      .where(eq(playersTable.id, player.id))
      .for("update");
    if (!p) return "Игрок не найден";
    await tx
      .update(playersTable)
      .set({ goldBalance: round2(p.goldBalance + t.rewardCoins) })
      .where(eq(playersTable.id, player.id));
    return null;
  });
  if (result) {
    res.status(400).json({ error: result });
    return;
  }
  res.json({ ok: true });
});

export { bumpTask };
export default router;
