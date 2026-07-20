import { Router, type IRouter } from "express";
import { eq, asc, desc } from "drizzle-orm";
import { z } from "zod/v4";
import { db, supportTicketsTable, supportMessagesTable } from "@workspace/db";
import { notifyAdmins } from "../lib/notify";

const router: IRouter = Router();

const CATEGORIES = [
  "Проблема с матчем",
  "Оплата и баланс",
  "Читер / жалоба",
  "Техническая проблема",
  "Другое",
];

router.get("/support/tickets", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const rows = await db
    .select()
    .from(supportTicketsTable)
    .where(eq(supportTicketsTable.playerId, player.id))
    .orderBy(desc(supportTicketsTable.id));
  res.json({
    categories: CATEGORIES,
    tickets: rows.map((t) => ({
      id: t.id,
      category: t.category,
      status: t.status,
      createdAt: t.createdAt.toISOString(),
    })),
  });
});

router.post("/support/tickets", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const parsed = z
    .object({
      category: z.string().min(1).max(100),
      text: z.string().min(1).max(4000),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Заполните категорию и текст обращения" });
    return;
  }
  const [ticket] = await db
    .insert(supportTicketsTable)
    .values({ playerId: player.id, category: parsed.data.category })
    .returning();
  await db.insert(supportMessagesTable).values({
    ticketId: ticket!.id,
    fromAdmin: false,
    text: parsed.data.text,
  });
  void notifyAdmins(
    `🆘 Новое обращение #${ticket!.id} — ${parsed.data.category}\nОт: ${player.gameNickname || player.username}\n\n${parsed.data.text}\n\nОтветить: /t ${ticket!.id} текст`,
  );
  res.json({ ok: true, id: ticket!.id });
});

router.get("/support/tickets/:id", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const id = Number(req.params.id);
  const [ticket] = await db
    .select()
    .from(supportTicketsTable)
    .where(eq(supportTicketsTable.id, id));
  if (!ticket || ticket.playerId !== player.id) {
    res.status(404).json({ error: "Обращение не найдено" });
    return;
  }
  const msgs = await db
    .select()
    .from(supportMessagesTable)
    .where(eq(supportMessagesTable.ticketId, id))
    .orderBy(asc(supportMessagesTable.id));
  res.json({
    id: ticket.id,
    category: ticket.category,
    status: ticket.status,
    createdAt: ticket.createdAt.toISOString(),
    messages: msgs.map((m) => ({
      id: m.id,
      fromAdmin: m.fromAdmin,
      text: m.text,
      createdAt: m.createdAt.toISOString(),
    })),
  });
});

router.post("/support/tickets/:id/messages", async (req, res): Promise<void> => {
  const player = req.player;
  if (!player) {
    res.status(401).json({ error: "Не авторизован" });
    return;
  }
  const id = Number(req.params.id);
  const parsed = z
    .object({ text: z.string().min(1).max(4000) })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Пустое сообщение" });
    return;
  }
  const [ticket] = await db
    .select()
    .from(supportTicketsTable)
    .where(eq(supportTicketsTable.id, id));
  if (!ticket || ticket.playerId !== player.id) {
    res.status(404).json({ error: "Обращение не найдено" });
    return;
  }
  if (ticket.status === "closed") {
    res.status(400).json({ error: "Обращение закрыто" });
    return;
  }
  await db.insert(supportMessagesTable).values({
    ticketId: id,
    fromAdmin: false,
    text: parsed.data.text,
  });
  await db
    .update(supportTicketsTable)
    .set({ status: "open" })
    .where(eq(supportTicketsTable.id, id));
  void notifyAdmins(
    `💬 Сообщение в обращении #${id} от ${player.gameNickname || player.username}:\n${parsed.data.text}\n\nОтветить: /t ${id} текст`,
  );
  res.json({ ok: true });
});

export default router;
