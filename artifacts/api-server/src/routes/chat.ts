import { Router, type IRouter } from "express";
import { desc, eq, inArray } from "drizzle-orm";
import { z } from "zod/v4";
import { db, globalMessagesTable, playersTable } from "@workspace/db";

const router: IRouter = Router();

const IMAGE_RE = /^data:image\/[a-z+.-]+;base64,/i;
const MAX_IMAGE = 1_500_000;

// --- Simple anti-spam: per-player cooldown + repeated-message filter ---
const lastSentAt = new Map<number, number>();
const lastText = new Map<number, string>();
const SEND_COOLDOWN_MS = 3000;

// Global platform chat: last 100 messages + all pinned admin messages.
router.get("/chat", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const recent = await db
    .select()
    .from(globalMessagesTable)
    .orderBy(desc(globalMessagesTable.id))
    .limit(100);
  const pinned = await db
    .select()
    .from(globalMessagesTable)
    .where(eq(globalMessagesTable.pinned, true))
    .orderBy(desc(globalMessagesTable.id))
    .limit(5);
  const all = [...recent, ...pinned.filter((p) => !recent.some((r) => r.id === p.id))];
  const pids = [
    ...new Set(all.map((m) => m.playerId).filter((x): x is number => x !== null)),
  ];
  const players = pids.length
    ? await db
        .select({
          id: playersTable.id,
          nickname: playersTable.gameNickname,
          avatar: playersTable.avatar,
          verified: playersTable.verified,
          rating: playersTable.rating,
        })
        .from(playersTable)
        .where(inArray(playersTable.id, pids))
    : [];
  const by = new Map(players.map((p) => [p.id, p]));
  const shape = (m: (typeof all)[number]) => {
    const p = m.playerId !== null ? by.get(m.playerId) : undefined;
    return {
      id: m.id,
      playerId: m.playerId,
      nickname: m.playerId === null ? "Администрация" : (p?.nickname ?? "Игрок"),
      avatar: p?.avatar ?? "",
      verified: p?.verified ?? false,
      rating: p?.rating ?? 0,
      admin: m.playerId === null,
      mine: m.playerId === player.id,
      pinned: m.pinned,
      text: m.text,
      image: m.image,
      createdAt: m.createdAt.toISOString(),
    };
  };
  res.json({
    pinned: pinned.map(shape),
    messages: recent.reverse().map(shape),
  });
});

router.post("/chat", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const parsed = z
    .object({
      text: z.string().max(500).optional(),
      image: z.string().max(MAX_IMAGE).optional(),
    })
    .safeParse(req.body);
  const text = (parsed.success ? (parsed.data.text ?? "") : "").trim();
  const image = parsed.success ? (parsed.data.image ?? "") : "";
  if (!parsed.success || (!text && !image) || (image && !IMAGE_RE.test(image))) {
    res.status(400).json({ error: "Пустое или некорректное сообщение" });
    return;
  }
  const now = Date.now();
  if (now - (lastSentAt.get(player.id) ?? 0) < SEND_COOLDOWN_MS) {
    res.status(429).json({ error: "Слишком часто. Подождите пару секунд." });
    return;
  }
  if (text && lastText.get(player.id) === text) {
    res.status(429).json({ error: "Не отправляйте одно и то же сообщение." });
    return;
  }
  lastSentAt.set(player.id, now);
  if (text) lastText.set(player.id, text);
  await db
    .insert(globalMessagesTable)
    .values({ playerId: player.id, text, image });
  res.json({ ok: true });
});

export default router;
