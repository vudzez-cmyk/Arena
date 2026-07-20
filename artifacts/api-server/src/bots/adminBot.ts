import { Bot, InlineKeyboard, type Context } from "grammy";
import { asc, desc, eq, ilike, or, sql } from "drizzle-orm";
import {
  db,
  withdrawalsTable,
  playersTable,
  userMinersTable,
  minersTable,
  purchasesTable,
  promoCodesTable,
  promoRedemptionsTable,
  adminChatsTable,
  matchesTable,
  matchMessagesTable,
  supportTicketsTable,
  supportMessagesTable,
  globalMessagesTable,
  tournamentsTable,
} from "@workspace/db";
import { entryPlayerIds, notifyPlayerIds } from "../lib/arena";
import { logger } from "../lib/logger";
import {
  tournamentsView,
  tournamentJudgeView,
  judgeMatch,
} from "./adminArena";

// Allow-list: comma-separated Telegram user IDs and/or usernames (with or
// without @) in ADMIN_TELEGRAM_IDS. Default-deny when unset/empty.
export function allowedIds(): string[] {
  return (process.env["ADMIN_TELEGRAM_IDS"] ?? "")
    .split(",")
    .map((s) => s.trim().replace(/^@/, "").toLowerCase())
    .filter(Boolean);
}

// Usernames in Telegram are mutable, so a username entry is only a bootstrap:
// the FIRST account that shows up with an allow-listed username gets pinned to
// its immutable numeric ID for the lifetime of the process. Any other account
// that later claims the same username is rejected.
const usernamePins = new Map<string, number>();

function isAllowed(ctx: Context): boolean {
  const list = allowedIds();
  const id = ctx.from?.id;
  if (!id) return false;
  if (list.includes(String(id))) return true;
  const username = (ctx.from?.username ?? "").toLowerCase();
  if (username === "" || !list.includes(username)) return false;
  const pinned = usernamePins.get(username);
  if (pinned === undefined) {
    usernamePins.set(username, id);
    logger.info({ username, id }, "admin username pinned to Telegram ID");
    return true;
  }
  return pinned === id;
}

// Chat ids of admins who have talked to the bot — used to deliver support
// tickets even when the allow-list contains usernames (can't message those).
export const adminChatIds = new Set<number>();

// Load previously seen operator chats from the DB so support tickets keep
// arriving after a server restart (before operators re-open the bot).
export async function loadAdminChats(): Promise<void> {
  try {
    const rows = await db.select().from(adminChatsTable);
    for (const r of rows) adminChatIds.add(r.chatId);
  } catch (err) {
    logger.warn({ err }, "failed to load persisted admin chats");
  }
}

function rememberAdminChat(chatId: number): void {
  if (adminChatIds.has(chatId)) return;
  adminChatIds.add(chatId);
  void db
    .insert(adminChatsTable)
    .values({ chatId })
    .onConflictDoNothing()
    .catch((err) => logger.warn({ err }, "failed to persist admin chat"));
}

function menu(): InlineKeyboard {
  return new InlineKeyboard()
    .text("🏆 Турниры", "tournaments")
    .row()
    .text("📥 Заявки на вывод", "withdrawals")
    .row()
    .text("📊 Статистика", "stats")
    .row()
    .text("🎟 Промокоды", "promos")
    .text("⛏ Майнеры", "miners")
    .row()
    .text("ℹ️ Команды", "help");
}

const MENU_TEXT = "🛠 <b>Админ-панель TOBDO</b>\n\nВыберите раздел:";

const HELP_TEXT = [
  "ℹ️ <b>Команды админ-панели</b>",
  "",
  "<b>Промокоды</b>",
  "<code>/promo_gold КОД сумма [макс_исп]</code> — код на ₽",
  "<code>/promo_miner КОД код_майнера [кол-во] [макс_исп]</code> — код на майнер",
  "<code>/promo_disc КОД процент [макс_исп]</code> — скидка на покупку",
  "<code>/promo_off КОД</code> — отключить код",
  "Макс. использований не указан = без ограничений.",
  "",
  "<b>Майнеры</b>",
  "<code>/setprice КОД цена</code> — изменить цену (₽), лимит добычи пересчитается",
  "<code>/setincome КОД доход</code> — изменить доходность (G/час)",
  "<code>/toggleminer КОД</code> — скрыть/показать в магазине",
  "",
  "<b>Игроки</b>",
  "<code>/user запрос</code> — найти игрока (username или Telegram ID)",
  "<code>/fee ID взнос</code> — установить взнос турнира (0 = бесплатно)",
  "<code>/c текст</code> — сообщение в общий чат · <code>/cpin текст</code> — закрепить · <code>/unpin ID</code>",
  "<code>/givegold запрос сумма</code> — начислить ₽ игроку",
  "",
  "<b>Рассылка</b>",
  "<code>/broadcast текст</code> — сообщение всем игрокам от главного бота",
].join("\n");

function fmtDate(d: Date): string {
  return d.toLocaleString("ru-RU", { timeZone: "Europe/Moscow" });
}

const backKb = (refresh: string) =>
  new InlineKeyboard().text("🔄 Обновить", refresh).row().text("⬅️ Меню", "menu");

async function withdrawalsView(): Promise<{ text: string; kb: InlineKeyboard }> {
  const rows = await db
    .select({ w: withdrawalsTable, username: playersTable.username })
    .from(withdrawalsTable)
    .leftJoin(playersTable, eq(playersTable.id, withdrawalsTable.playerId))
    .where(eq(withdrawalsTable.status, "pending"))
    .orderBy(desc(withdrawalsTable.createdAt))
    .limit(10);

  const kb = new InlineKeyboard();
  if (rows.length === 0) {
    kb.text("🔄 Обновить", "withdrawals").row().text("⬅️ Меню", "menu");
    return { text: "📥 <b>Заявки на вывод</b>\n\nНовых заявок нет ✅", kb };
  }

  const lines = ["📥 <b>Заявки на вывод (в обработке)</b>", ""];
  for (const r of rows) {
    lines.push(
      `#${r.w.id} — <b>${r.w.amountGold} ₽</b> · @${r.username ?? "?"} · ID: <code>${r.w.destination}</code> · ${fmtDate(r.w.createdAt)}`,
    );
    kb.text(`✅ #${r.w.id}`, `approve:${r.w.id}`)
      .text(`❌ #${r.w.id}`, `reject:${r.w.id}`)
      .row();
  }
  lines.push("", "✅ — выплачено, ❌ — отклонить (деньги вернутся на баланс).");
  kb.text("🔄 Обновить", "withdrawals").row().text("⬅️ Меню", "menu");
  return { text: lines.join("\n"), kb };
}

async function statsView(): Promise<string> {
  const [players] = await db
    .select({
      count: sql<number>`count(*)::int`,
      gold: sql<number>`coalesce(sum(${playersTable.goldBalance}), 0)::float`,
    })
    .from(playersTable);
  const [mined] = await db
    .select({
      qty: sql<number>`coalesce(sum(${userMinersTable.quantity}), 0)::int`,
      produced: sql<number>`coalesce(sum(${userMinersTable.producedGold}), 0)::float`,
    })
    .from(userMinersTable);
  const [purch] = await db
    .select({
      count: sql<number>`count(*)::int`,
      units: sql<number>`coalesce(sum(${purchasesTable.quantity}), 0)::int`,
      revenue: sql<number>`coalesce(sum(${purchasesTable.pricePaid}), 0)::float`,
      today: sql<number>`coalesce(sum(${purchasesTable.pricePaid}) filter (where ${purchasesTable.createdAt} >= now() - interval '24 hours'), 0)::float`,
    })
    .from(purchasesTable);
  const [promos] = await db
    .select({ uses: sql<number>`count(*)::int` })
    .from(promoRedemptionsTable);
  const byStatus = await db
    .select({
      status: withdrawalsTable.status,
      count: sql<number>`count(*)::int`,
      total: sql<number>`coalesce(sum(${withdrawalsTable.amountGold}), 0)::float`,
    })
    .from(withdrawalsTable)
    .groupBy(withdrawalsTable.status);

  const statusRu: Record<string, string> = {
    pending: "в обработке",
    completed: "выплачено",
    rejected: "отклонено",
  };
  const wLines =
    byStatus.length === 0
      ? ["— заявок ещё не было"]
      : byStatus.map(
          (s) =>
            `— ${statusRu[s.status] ?? s.status}: ${s.count} шт. на ${Math.round(s.total)} ₽`,
        );

  return [
    "📊 <b>Статистика</b>",
    "",
    `👥 Игроков: <b>${players?.count ?? 0}</b>`,
    `💰 Балансы игроков: <b>${Math.round(players?.gold ?? 0)} ₽</b>`,
    `⚡️ Намайнено всего: <b>${Math.round(mined?.produced ?? 0)} ₽</b>`,
    `⛏ Майнеров у игроков: <b>${mined?.qty ?? 0}</b>`,
    "",
    "🛒 <b>Покупки</b>",
    `— покупок: ${purch?.count ?? 0} (${purch?.units ?? 0} майнеров)`,
    `— выручка: ${Math.round(purch?.revenue ?? 0)} ₽`,
    `— за 24 часа: ${Math.round(purch?.today ?? 0)} ₽`,
    "",
    `🎟 Промокодов активировано: ${promos?.uses ?? 0}`,
    "",
    "📤 <b>Выводы</b>",
    ...wLines,
  ].join("\n");
}

async function promosView(): Promise<{ text: string; kb: InlineKeyboard }> {
  const rows = await db
    .select()
    .from(promoCodesTable)
    .orderBy(desc(promoCodesTable.createdAt))
    .limit(15);
  const kb = new InlineKeyboard();
  const lines = ["🎟 <b>Промокоды</b>", ""];
  if (rows.length === 0) {
    lines.push("Промокодов пока нет.");
  }
  for (const p of rows) {
    const what =
      p.kind === "gold"
        ? `${p.amountGold} ₽`
        : p.kind === "miner"
          ? `майнер #${p.minerId} ×${p.minerQty}`
          : `скидка ${p.discountPercent}%`;
    const uses = p.maxUses > 0 ? `${p.usedCount}/${p.maxUses}` : `${p.usedCount}/∞`;
    lines.push(
      `${p.active ? "🟢" : "🔴"} <code>${p.code}</code> — ${what} · исп.: ${uses}`,
    );
    kb.text(`${p.active ? "🔴 Выкл" : "🟢 Вкл"} ${p.code}`, `promo_toggle:${p.id}`).row();
  }
  lines.push("", "➕ Создать промокод — кнопкой ниже (или командами, см. ℹ️).");
  kb.text("➕ Создать промокод", "promo_new").row();
  kb.text("🔄 Обновить", "promos").row().text("⬅️ Меню", "menu");
  return { text: lines.join("\n"), kb };
}

async function minersView(): Promise<{ text: string; kb: InlineKeyboard }> {
  const rows = await db
    .select()
    .from(minersTable)
    .orderBy(asc(minersTable.sortOrder));
  const lines = ["⛏ <b>Каталог майнеров</b>", ""];
  const kb = new InlineKeyboard();
  for (const m of rows) {
    lines.push(
      `${m.available ? "🟢" : "🔴"} <code>${m.code}</code> ${m.name}`,
      `   цена: ${m.price} ₽ · доход: ${m.incomePerHour} ₽/ч · лимит: ${m.lifetimeCap} ₽`,
    );
  }
  // Miner buttons, 3 per row.
  rows.forEach((m, i) => {
    kb.text(`⚙️ ${m.code}`, `miner:${m.id}`);
    if (i % 3 === 2) kb.row();
  });
  lines.push("", "Нажмите ⚙️ на майнере, чтобы изменить цену или доходность.");
  kb.row().text("🔄 Обновить", "miners").row().text("⬅️ Меню", "menu");
  return { text: lines.join("\n"), kb };
}

async function minerDetailView(
  id: number,
): Promise<{ text: string; kb: InlineKeyboard } | null> {
  const [m] = await db
    .select()
    .from(minersTable)
    .where(eq(minersTable.id, id))
    .limit(1);
  if (!m) return null;
  const text = [
    `⚙️ <b>${m.name}</b> (<code>${m.code}</code>)`,
    "",
    `💰 Цена: <b>${m.price} ₽</b>`,
    `⚡️ Доходность: <b>${m.incomePerHour} ₽/ч</b>`,
    `📦 Лимит добычи: <b>${m.lifetimeCap} ₽</b>`,
    `Магазин: ${m.available ? "🟢 показан" : "🔴 скрыт"}`,
  ].join("\n");
  const kb = new InlineKeyboard()
    .text("💰 Изменить цену", `mprice:${m.id}`)
    .row()
    .text("⚡️ Изменить доходность", `mincome:${m.id}`)
    .row()
    .text(m.available ? "🔴 Скрыть из магазина" : "🟢 Показать в магазине", `mtoggle:${m.id}`)
    .row()
    .text("⬅️ К списку", "miners");
  return { text, kb };
}

// Waiting-for-value state per admin chat: pressing "Изменить цену/доходность"
// makes the next text message from that admin the new value.
type PendingEdit = { action: "price" | "income"; minerId: number };
const pendingEdits = new Map<number, PendingEdit>();

// Step-by-step promo creation wizard, per admin chat.
type PromoWizard = {
  kind: "gold" | "miner" | "discount";
  step: "code" | "value" | "uses";
  minerId?: number;
  minerName?: string;
  code?: string;
  value?: number;
};
const promoWizards = new Map<number, PromoWizard>();

function wizardValuePrompt(w: PromoWizard): string {
  if (w.kind === "gold") return "💰 Сколько ₽ начислять по коду? (например: 100)";
  if (w.kind === "discount") return "🏷 Какой процент скидки? (1–90, например: 20)";
  return `📦 Сколько майнеров «${w.minerName}» выдавать? (например: 1)`;
}

async function resolveWithdrawal(
  id: number,
  action: "approve" | "reject",
): Promise<string> {
  return db.transaction(async (tx) => {
    const [w] = await tx
      .select()
      .from(withdrawalsTable)
      .where(eq(withdrawalsTable.id, id))
      .for("update");
    if (!w) return `Заявка #${id} не найдена.`;
    if (w.status !== "pending") return `Заявка #${id} уже обработана (${w.status}).`;

    if (action === "approve") {
      await tx
        .update(withdrawalsTable)
        .set({ status: "completed" })
        .where(eq(withdrawalsTable.id, id));
      return `✅ Заявка #${id} на ${w.amountGold} ₽ отмечена выплаченной.`;
    }

    await tx
      .update(withdrawalsTable)
      .set({ status: "rejected" })
      .where(eq(withdrawalsTable.id, id));
    await tx
      .update(playersTable)
      .set({ goldBalance: sql`${playersTable.goldBalance} + ${w.amountGold}` })
      .where(eq(playersTable.id, w.playerId));
    return `❌ Заявка #${id} отклонена, ${w.amountGold} ₽ возвращены на баланс игрока.`;
  });
}

// --- helpers for text commands ----------------------------------------------

function args(text: string): string[] {
  return text.trim().split(/\s+/).slice(1);
}

async function findPlayer(query: string) {
  const q = query.replace(/^@/, "");
  const [p] = await db
    .select()
    .from(playersTable)
    .where(
      or(eq(playersTable.telegramId, q), ilike(playersTable.username, q)),
    )
    .limit(1);
  return p;
}

async function findMinerByCode(code: string) {
  const [m] = await db
    .select()
    .from(minersTable)
    .where(ilike(minersTable.code, code))
    .limit(1);
  return m;
}

function validPromoCode(code: string): boolean {
  return /^[A-Za-z0-9_-]{3,32}$/.test(code);
}

async function createPromo(values: typeof promoCodesTable.$inferInsert): Promise<string> {
  try {
    await db.insert(promoCodesTable).values(values);
    return `✅ Промокод <code>${values.code}</code> создан.`;
  } catch (err) {
    if (String(err).includes("unique")) return "⚠️ Такой код уже существует.";
    throw err;
  }
}

export type BroadcastFn = (text: string) => Promise<{ sent: number; failed: number }>;

export function createAdminBot(token: string, broadcast?: BroadcastFn): Bot {
  const bot = new Bot(token);

  bot.use(async (ctx, next) => {
    if (!isAllowed(ctx)) {
      if (ctx.callbackQuery) {
        await ctx.answerCallbackQuery();
      } else if (allowedIds().length === 0) {
        await ctx.reply(
          `⛔️ Доступ закрыт: список админов пуст.\n\nЧтобы получить доступ, добавьте свой Telegram ID в секрет ADMIN_TELEGRAM_IDS.\nВаш ID: ${ctx.from?.id ?? "?"}`,
        );
      } else {
        await ctx.reply("⛔️ Доступ запрещён.");
      }
      return;
    }
    if (ctx.from?.id) rememberAdminChat(ctx.from.id);
    await next();
  });

  bot.command("start", async (ctx) => {
    await ctx.reply(MENU_TEXT, { parse_mode: "HTML", reply_markup: menu() });
  });

  // --- promo commands ---
  bot.command("promo_gold", async (ctx) => {
    const [code, amountRaw, usesRaw] = args(ctx.message?.text ?? "");
    const amount = Number(amountRaw);
    const uses = usesRaw ? Number(usesRaw) : 0;
    if (!code || !validPromoCode(code) || !Number.isFinite(amount) || amount <= 0 || !Number.isInteger(uses) || uses < 0) {
      await ctx.reply("Формат: /promo_gold КОД сумма [макс_исп]\nКод: 3–32 символа (буквы/цифры/-/_).");
      return;
    }
    await ctx.reply(
      await createPromo({ code: code.toUpperCase(), kind: "gold", amountGold: amount, maxUses: uses }),
      { parse_mode: "HTML" },
    );
  });

  bot.command("promo_miner", async (ctx) => {
    const [code, minerCode, qtyRaw, usesRaw] = args(ctx.message?.text ?? "");
    const qty = qtyRaw ? Number(qtyRaw) : 1;
    const uses = usesRaw ? Number(usesRaw) : 0;
    if (!code || !validPromoCode(code) || !minerCode || !Number.isInteger(qty) || qty < 1 || !Number.isInteger(uses) || uses < 0) {
      await ctx.reply("Формат: /promo_miner КОД код_майнера [кол-во] [макс_исп]");
      return;
    }
    const miner = await findMinerByCode(minerCode);
    if (!miner) {
      await ctx.reply(`Майнер с кодом «${minerCode}» не найден. Смотрите раздел ⛏ Майнеры.`);
      return;
    }
    await ctx.reply(
      await createPromo({ code: code.toUpperCase(), kind: "miner", minerId: miner.id, minerQty: qty, maxUses: uses }),
      { parse_mode: "HTML" },
    );
  });

  bot.command("promo_disc", async (ctx) => {
    const [code, pctRaw, usesRaw] = args(ctx.message?.text ?? "");
    const pct = Number(pctRaw);
    const uses = usesRaw ? Number(usesRaw) : 0;
    if (!code || !validPromoCode(code) || !Number.isFinite(pct) || pct <= 0 || pct > 90 || !Number.isInteger(uses) || uses < 0) {
      await ctx.reply("Формат: /promo_disc КОД процент(1–90) [макс_исп]");
      return;
    }
    await ctx.reply(
      await createPromo({ code: code.toUpperCase(), kind: "discount", discountPercent: pct, maxUses: uses }),
      { parse_mode: "HTML" },
    );
  });

  bot.command("promo_off", async (ctx) => {
    const [code] = args(ctx.message?.text ?? "");
    if (!code) {
      await ctx.reply("Формат: /promo_off КОД");
      return;
    }
    const updated = await db
      .update(promoCodesTable)
      .set({ active: false })
      .where(sql`lower(${promoCodesTable.code}) = lower(${code})`)
      .returning();
    await ctx.reply(updated.length > 0 ? `🔴 Код ${code.toUpperCase()} отключён.` : "Код не найден.");
  });

  // --- miner catalog commands ---
  bot.command("setprice", async (ctx) => {
    const [minerCode, priceRaw] = args(ctx.message?.text ?? "");
    const price = Number(priceRaw);
    if (!minerCode || !Number.isFinite(price) || price <= 0) {
      await ctx.reply("Формат: /setprice КОД цена(₽)");
      return;
    }
    const miner = await findMinerByCode(minerCode);
    if (!miner) {
      await ctx.reply(`Майнер «${minerCode}» не найден.`);
      return;
    }
    // Lifetime cap follows price: cap = price × 2 × курс 0.6 = price × 1.2.
    const lifetimeCap = Math.round(price * 1.2);
    await db
      .update(minersTable)
      .set({ price, lifetimeCap })
      .where(eq(minersTable.id, miner.id));
    await ctx.reply(
      `✅ ${miner.name}: цена ${price} ₽, лимит добычи ${lifetimeCap} ₽.\nНовая цена действует для будущих покупок.`,
    );
  });

  bot.command("setincome", async (ctx) => {
    const [minerCode, incomeRaw] = args(ctx.message?.text ?? "");
    const income = Number(incomeRaw);
    if (!minerCode || !Number.isFinite(income) || income <= 0) {
      await ctx.reply("Формат: /setincome КОД доход(G/час)");
      return;
    }
    const miner = await findMinerByCode(minerCode);
    if (!miner) {
      await ctx.reply(`Майнер «${minerCode}» не найден.`);
      return;
    }
    await db
      .update(minersTable)
      .set({ incomePerHour: income })
      .where(eq(minersTable.id, miner.id));
    await ctx.reply(
      `✅ ${miner.name}: доходность ${income} ₽/час (действует и для уже купленных).`,
    );
  });

  bot.command("toggleminer", async (ctx) => {
    const [minerCode] = args(ctx.message?.text ?? "");
    if (!minerCode) {
      await ctx.reply("Формат: /toggleminer КОД");
      return;
    }
    const miner = await findMinerByCode(minerCode);
    if (!miner) {
      await ctx.reply(`Майнер «${minerCode}» не найден.`);
      return;
    }
    await db
      .update(minersTable)
      .set({ available: !miner.available })
      .where(eq(minersTable.id, miner.id));
    await ctx.reply(
      `${!miner.available ? "🟢 Показан в магазине" : "🔴 Скрыт из магазина"}: ${miner.name}`,
    );
  });

  // --- player commands ---
  bot.command("user", async (ctx) => {
    const [query] = args(ctx.message?.text ?? "");
    if (!query) {
      await ctx.reply("Формат: /user @username или /user TelegramID");
      return;
    }
    const p = await findPlayer(query);
    if (!p) {
      await ctx.reply("Игрок не найден.");
      return;
    }
    const [mine] = await db
      .select({
        qty: sql<number>`coalesce(sum(${userMinersTable.quantity}), 0)::int`,
        produced: sql<number>`coalesce(sum(${userMinersTable.producedGold}), 0)::float`,
      })
      .from(userMinersTable)
      .where(eq(userMinersTable.playerId, p.id));
    await ctx.reply(
      [
        `👤 <b>@${p.username}</b> (TG: <code>${p.telegramId || "—"}</code>)`,
        `💰 Баланс: ${Math.round(p.goldBalance * 100) / 100} ₽`,
        `⛏ Майнеров: ${mine?.qty ?? 0} · намайнено ${Math.round(mine?.produced ?? 0)} ₽`,
        `🛒 Потрачено: ${p.totalSpent} ₽`,
        `🏷 Скидка: ${p.discountPercent}%`,
        `🤝 Рефералов: ${p.referralCount}`,
        `⚔️ Рейтинг: ${p.rating} · ${p.wins}П/${p.losses}Пр`,
        ...(await violationLines(p.id)),
      ].join("\n"),
      { parse_mode: "HTML" },
    );
  });

  // Violation history for admins: tickets filed by the player and disputes
  // filed by opponents against matches the player took part in.
  const violationLines = async (playerId: number): Promise<string[]> => {
    const byMe = await db
      .select({
        n: sql<number>`count(*)::int`,
        cheat: sql<number>`count(*) filter (where ${supportTicketsTable.category} = 'Читер / жалоба')::int`,
        disputes: sql<number>`count(*) filter (where ${supportTicketsTable.matchId} is not null)::int`,
      })
      .from(supportTicketsTable)
      .where(eq(supportTicketsTable.playerId, playerId));
    const againstRes = await db.execute(sql`
      SELECT count(*)::int AS n FROM support_tickets st
      WHERE st.match_id IS NOT NULL AND st.player_id <> ${playerId}
        AND st.match_id IN (
          SELECT m.id FROM matches m
          WHERE m.entry_a IN (SELECT e.id FROM tournament_entries e
                 LEFT JOIN team_members tm ON tm.team_id = e.team_id
                 WHERE e.player_id = ${playerId} OR tm.player_id = ${playerId})
             OR m.entry_b IN (SELECT e.id FROM tournament_entries e
                 LEFT JOIN team_members tm ON tm.team_id = e.team_id
                 WHERE e.player_id = ${playerId} OR tm.player_id = ${playerId}))`);
    const against =
      ((againstRes as unknown as { rows: { n: number }[] }).rows?.[0]?.n) ?? 0;
    const b = byMe[0];
    return [
      `🚨 Обращений: ${b?.n ?? 0} (жалоб на читеров: ${b?.cheat ?? 0}, споров: ${b?.disputes ?? 0})`,
      `⚖️ Споров против его матчей: ${against}`,
    ];
  };

  // Set the entry fee of an OPEN tournament: /fee <tournamentId> <рубли>
  bot.command("fee", async (ctx) => {
    const [idRaw, feeRaw] = args(ctx.message?.text ?? "");
    const id = Number(idRaw);
    const fee = Number(feeRaw);
    if (!Number.isInteger(id) || !Number.isInteger(fee) || fee < 0) {
      await ctx.reply("Формат: /fee ID_турнира взнос_в_рублях (0 = бесплатный)");
      return;
    }
    // Atomic: lock the tournament row and recheck open + no entries so a
    // concurrent join can't create mixed-fee participants.
    const msg = await db.transaction(async (tx) => {
      const [t] = await tx
        .select()
        .from(tournamentsTable)
        .where(eq(tournamentsTable.id, id))
        .for("update");
      if (!t) return "Турнир не найден.";
      if (t.status !== "open")
        return "Взнос можно менять только у турнира со статусом open.";
      const [{ n }] = (
        (await tx.execute(
          sql`SELECT count(*)::int AS n FROM tournament_entries WHERE tournament_id = ${id}`,
        )) as unknown as { rows: { n: number }[] }
      ).rows;
      if ((n ?? 0) > 0)
        return "В турнире уже есть участники — взнос менять нельзя (они платили по старой цене). Создайте новый турнир.";
      await tx
        .update(tournamentsTable)
        .set({ entryFee: fee })
        .where(eq(tournamentsTable.id, id));
      return fee > 0
        ? `✅ Турнир «${t.title}» (#${id}): взнос ${fee} ₽. Призовой фонд = 80% собранного.`
        : `✅ Турнир «${t.title}» (#${id}) теперь бесплатный.`;
    });
    await ctx.reply(msg);
  });

  bot.command("givegold", async (ctx) => {
    const [query, amountRaw] = args(ctx.message?.text ?? "");
    const amount = Number(amountRaw);
    if (!query || !Number.isFinite(amount) || amount === 0) {
      await ctx.reply("Формат: /givegold @username сумма (можно отрицательную)");
      return;
    }
    const p = await findPlayer(query);
    if (!p) {
      await ctx.reply("Игрок не найден.");
      return;
    }
    await db
      .update(playersTable)
      .set({ goldBalance: sql`${playersTable.goldBalance} + ${amount}` })
      .where(eq(playersTable.id, p.id));
    await ctx.reply(`✅ @${p.username}: ${amount > 0 ? "+" : ""}${amount} ₽.`);
  });

  // Reply into a match chat: /m <matchId> текст
  bot.command("m", async (ctx) => {
    const raw = (ctx.message?.text ?? "").replace(/^\/m\s*/, "").trim();
    const sp = raw.indexOf(" ");
    const id = Number(sp === -1 ? raw : raw.slice(0, sp));
    const text = sp === -1 ? "" : raw.slice(sp + 1).trim();
    if (!Number.isInteger(id) || !text) {
      await ctx.reply("Формат: /m ID_матча текст ответа");
      return;
    }
    const [match] = await db
      .select()
      .from(matchesTable)
      .where(eq(matchesTable.id, id));
    if (!match) {
      await ctx.reply("Матч не найден.");
      return;
    }
    await db
      .insert(matchMessagesTable)
      .values({ matchId: id, playerId: null, text });
    const ids = [
      ...(match.entryA ? await entryPlayerIds(match.entryA) : []),
      ...(match.entryB ? await entryPlayerIds(match.entryB) : []),
    ];
    void notifyPlayerIds(
      ids,
      `👮 Администратор ответил в чате матча #${id}. Откройте приложение.`,
    );
    await ctx.reply(`✅ Отправлено в чат матча #${id}.`);
  });

  // Reply to a support ticket: /t <ticketId> текст
  bot.command("t", async (ctx) => {
    const raw = (ctx.message?.text ?? "").replace(/^\/t\s*/, "").trim();
    const sp = raw.indexOf(" ");
    const id = Number(sp === -1 ? raw : raw.slice(0, sp));
    const text = sp === -1 ? "" : raw.slice(sp + 1).trim();
    if (!Number.isInteger(id) || !text) {
      await ctx.reply("Формат: /t ID_обращения текст ответа");
      return;
    }
    const [ticket] = await db
      .select()
      .from(supportTicketsTable)
      .where(eq(supportTicketsTable.id, id));
    if (!ticket) {
      await ctx.reply("Обращение не найдено.");
      return;
    }
    await db
      .insert(supportMessagesTable)
      .values({ ticketId: id, fromAdmin: true, text });
    await db
      .update(supportTicketsTable)
      .set({ status: "answered" })
      .where(eq(supportTicketsTable.id, id));
    void notifyPlayerIds(
      [ticket.playerId],
      `💬 Поддержка ответила на ваше обращение #${id}. Откройте раздел «Поддержка» в приложении.`,
    );
    await ctx.reply(`✅ Ответ отправлен (обращение #${id}).`);
  });

  // Post to the global platform chat: /c текст (or /cpin текст to pin)
  const postGlobal = async (ctx: Context, cmd: "c" | "cpin") => {
    const text = (ctx.message?.text ?? "")
      .replace(new RegExp(`^\\/${cmd}\\s*`), "")
      .trim();
    if (!text) {
      await ctx.reply(`Формат: /${cmd} текст сообщения`);
      return;
    }
    await db
      .insert(globalMessagesTable)
      .values({ playerId: null, text, pinned: cmd === "cpin" });
    await ctx.reply(
      cmd === "cpin"
        ? "📌 Закреплённое сообщение опубликовано в общем чате."
        : "✅ Сообщение опубликовано в общем чате.",
    );
  };
  bot.command("c", (ctx) => postGlobal(ctx, "c"));
  bot.command("cpin", (ctx) => postGlobal(ctx, "cpin"));

  // Unpin a pinned global-chat message: /unpin <messageId>
  bot.command("unpin", async (ctx) => {
    const id = Number((ctx.message?.text ?? "").replace(/^\/unpin\s*/, "").trim());
    if (!Number.isInteger(id)) {
      await ctx.reply("Формат: /unpin ID_сообщения");
      return;
    }
    await db
      .update(globalMessagesTable)
      .set({ pinned: false })
      .where(eq(globalMessagesTable.id, id));
    await ctx.reply(`✅ Сообщение #${id} откреплено.`);
  });

  // Close a support ticket: /tclose <ticketId>
  bot.command("tclose", async (ctx) => {
    const id = Number((ctx.message?.text ?? "").replace(/^\/tclose\s*/, "").trim());
    if (!Number.isInteger(id)) {
      await ctx.reply("Формат: /tclose ID_обращения");
      return;
    }
    await db
      .update(supportTicketsTable)
      .set({ status: "closed" })
      .where(eq(supportTicketsTable.id, id));
    await ctx.reply(`✅ Обращение #${id} закрыто.`);
  });

  // --- broadcast (one campaign at a time) ---
  let broadcastRunning = false;
  bot.command("broadcast", async (ctx) => {
    const text = (ctx.message?.text ?? "").replace(/^\/broadcast\s*/, "").trim();
    if (!text) {
      await ctx.reply("Формат: /broadcast текст сообщения");
      return;
    }
    if (!broadcast) {
      await ctx.reply("Главный бот не запущен — рассылка недоступна.");
      return;
    }
    if (broadcastRunning) {
      await ctx.reply("⏳ Рассылка уже идёт — дождитесь её окончания.");
      return;
    }
    broadcastRunning = true;
    try {
      await ctx.reply("📣 Рассылка запущена…");
      const { sent, failed } = await broadcast(text);
      await ctx.reply(`📣 Готово: доставлено ${sent}, не доставлено ${failed}.`);
    } finally {
      broadcastRunning = false;
    }
  });

  bot.on("callback_query:data", async (ctx) => {
    const data = ctx.callbackQuery.data;
    await ctx.answerCallbackQuery();

    try {
      if (data === "menu") {
        await ctx.editMessageText(MENU_TEXT, { parse_mode: "HTML", reply_markup: menu() });
      } else if (data === "tournaments") {
        const { text, kb } = await tournamentsView();
        await ctx.editMessageText(text, { parse_mode: "HTML", reply_markup: kb });
      } else if (data.startsWith("trn:")) {
        const id = Number(data.split(":")[1]);
        const view = Number.isInteger(id) ? await tournamentJudgeView(id) : null;
        if (view) {
          await ctx.editMessageText(view.text, {
            parse_mode: "HTML",
            reply_markup: view.kb,
          });
        }
      } else if (data.startsWith("mwin:")) {
        const [, midRaw, eidRaw] = data.split(":");
        const matchId = Number(midRaw);
        const entryId = Number(eidRaw);
        const err = await judgeMatch(matchId, entryId);
        if (err) {
          await ctx.reply(`⚠️ ${err}`);
        } else {
          const [m] = await db
            .select()
            .from(matchesTable)
            .where(eq(matchesTable.id, matchId))
            .limit(1);
          const view = m ? await tournamentJudgeView(m.tournamentId) : null;
          if (view) {
            await ctx.editMessageText(view.text, {
              parse_mode: "HTML",
              reply_markup: view.kb,
            });
          }
        }
      } else if (data === "withdrawals") {
        const { text, kb } = await withdrawalsView();
        await ctx.editMessageText(text, { parse_mode: "HTML", reply_markup: kb });
      } else if (data === "stats") {
        await ctx.editMessageText(await statsView(), {
          parse_mode: "HTML",
          reply_markup: backKb("stats"),
        });
      } else if (data === "promos") {
        const { text, kb } = await promosView();
        await ctx.editMessageText(text, { parse_mode: "HTML", reply_markup: kb });
      } else if (data === "miners") {
        const { text, kb } = await minersView();
        await ctx.editMessageText(text, { parse_mode: "HTML", reply_markup: kb });
      } else if (data.startsWith("miner:")) {
        const id = Number(data.split(":")[1]);
        const view = Number.isInteger(id) ? await minerDetailView(id) : null;
        if (view) {
          if (ctx.chat?.id) pendingEdits.delete(ctx.chat.id);
          await ctx.editMessageText(view.text, {
            parse_mode: "HTML",
            reply_markup: view.kb,
          });
        }
      } else if (data.startsWith("mprice:") || data.startsWith("mincome:")) {
        const id = Number(data.split(":")[1]);
        if (!Number.isInteger(id) || id <= 0 || !ctx.chat?.id) return;
        const isPrice = data.startsWith("mprice:");
        pendingEdits.set(ctx.chat.id, {
          action: isPrice ? "price" : "income",
          minerId: id,
        });
        await ctx.reply(
          isPrice
            ? "💰 Введите новую цену в ₽ (например: 149):"
            : "⚡️ Введите новую доходность в ₽/час (например: 0.25):",
        );
      } else if (data.startsWith("mtoggle:")) {
        const id = Number(data.split(":")[1]);
        if (!Number.isInteger(id) || id <= 0) return;
        const [m] = await db
          .select()
          .from(minersTable)
          .where(eq(minersTable.id, id))
          .limit(1);
        if (m) {
          await db
            .update(minersTable)
            .set({ available: !m.available })
            .where(eq(minersTable.id, id));
        }
        const view = await minerDetailView(id);
        if (view) {
          await ctx.editMessageText(view.text, {
            parse_mode: "HTML",
            reply_markup: view.kb,
          });
        }
      } else if (data === "help") {
        await ctx.editMessageText(HELP_TEXT, {
          parse_mode: "HTML",
          reply_markup: new InlineKeyboard().text("⬅️ Меню", "menu"),
        });
      } else if (data === "promo_new") {
        if (ctx.chat?.id) promoWizards.delete(ctx.chat.id);
        await ctx.reply("🎟 На что создаём промокод?", {
          reply_markup: new InlineKeyboard()
            .text("💰 Рубли", "pnew:gold")
            .row()
            .text("⛏ Майнер", "pnew:miner")
            .row()
            .text("🏷 Скидка на покупку", "pnew:discount")
            .row()
            .text("✖️ Отмена", "pnew:cancel"),
        });
      } else if (data.startsWith("pnew:")) {
        const kind = data.split(":")[1];
        if (!ctx.chat?.id) return;
        if (kind === "cancel") {
          promoWizards.delete(ctx.chat.id);
          await ctx.reply("Создание промокода отменено.");
          return;
        }
        if (kind === "miner") {
          const rows = await db
            .select()
            .from(minersTable)
            .orderBy(asc(minersTable.sortOrder));
          const kb = new InlineKeyboard();
          rows.forEach((m, i) => {
            kb.text(m.code, `pnewminer:${m.id}`);
            if (i % 3 === 2) kb.row();
          });
          kb.row().text("✖️ Отмена", "pnew:cancel");
          await ctx.reply("⛏ Какой майнер выдавать по коду?", {
            reply_markup: kb,
          });
          return;
        }
        if (kind === "gold" || kind === "discount") {
          promoWizards.set(ctx.chat.id, { kind, step: "code" });
          await ctx.reply(
            "✏️ Введите название промокода (3–32 символа, буквы/цифры/-/_):",
          );
        }
      } else if (data.startsWith("pnewminer:")) {
        const id = Number(data.split(":")[1]);
        if (!Number.isInteger(id) || id <= 0 || !ctx.chat?.id) return;
        const [m] = await db
          .select()
          .from(minersTable)
          .where(eq(minersTable.id, id))
          .limit(1);
        if (!m) return;
        promoWizards.set(ctx.chat.id, {
          kind: "miner",
          step: "code",
          minerId: m.id,
          minerName: m.name,
        });
        await ctx.reply(
          `Выбран: ${m.name}\n\n✏️ Введите название промокода (3–32 символа, буквы/цифры/-/_):`,
        );
      } else if (data.startsWith("promo_toggle:")) {
        const id = Number(data.split(":")[1]);
        if (!Number.isInteger(id) || id <= 0) return;
        const [p] = await db
          .select()
          .from(promoCodesTable)
          .where(eq(promoCodesTable.id, id))
          .limit(1);
        if (p) {
          await db
            .update(promoCodesTable)
            .set({ active: !p.active })
            .where(eq(promoCodesTable.id, id));
        }
        const { text, kb } = await promosView();
        await ctx.editMessageText(text, { parse_mode: "HTML", reply_markup: kb });
      } else if (data.startsWith("approve:") || data.startsWith("reject:")) {
        const [action, idRaw] = data.split(":");
        const id = Number(idRaw);
        if (!Number.isInteger(id) || id <= 0) return;
        const result = await resolveWithdrawal(id, action === "approve" ? "approve" : "reject");
        await ctx.reply(result);
        const { text, kb } = await withdrawalsView();
        await ctx.editMessageText(text, { parse_mode: "HTML", reply_markup: kb });
      }
    } catch (err) {
      // "message is not modified" — harmless when refreshing an unchanged list.
      if (String(err).includes("message is not modified")) return;
      throw err;
    }
  });

  bot.on("message:text", async (ctx) => {
    // --- promo wizard steps ---
    const wiz = promoWizards.get(ctx.chat.id);
    if (wiz) {
      const input = ctx.message.text.trim();
      if (wiz.step === "code") {
        const code = input.toUpperCase();
        if (!validPromoCode(code)) {
          await ctx.reply("Код должен быть 3–32 символа: буквы, цифры, - или _. Попробуйте ещё раз:");
          return;
        }
        const [exists] = await db
          .select({ id: promoCodesTable.id })
          .from(promoCodesTable)
          .where(sql`lower(${promoCodesTable.code}) = lower(${code})`)
          .limit(1);
        if (exists) {
          await ctx.reply("Такой код уже существует. Введите другое название:");
          return;
        }
        wiz.code = code;
        wiz.step = "value";
        await ctx.reply(wizardValuePrompt(wiz));
        return;
      }
      if (wiz.step === "value") {
        const value = Number(input.replace(",", "."));
        const bad =
          !Number.isFinite(value) ||
          value <= 0 ||
          (wiz.kind === "discount" && (value > 90 || !Number.isInteger(value))) ||
          (wiz.kind === "miner" && !Number.isInteger(value));
        if (bad) {
          await ctx.reply(
            wiz.kind === "discount"
              ? "Нужно целое число от 1 до 90. Попробуйте ещё раз:"
              : "Нужно положительное число. Попробуйте ещё раз:",
          );
          return;
        }
        wiz.value = value;
        wiz.step = "uses";
        await ctx.reply(
          "🔢 Сколько раз код можно использовать? (число, или 0 — без ограничений)",
        );
        return;
      }
      // step === "uses"
      const uses = Number(input);
      if (!Number.isInteger(uses) || uses < 0) {
        await ctx.reply("Нужно целое число ≥ 0. Попробуйте ещё раз:");
        return;
      }
      promoWizards.delete(ctx.chat.id);
      const summary =
        wiz.kind === "gold"
          ? `${wiz.value} ₽`
          : wiz.kind === "discount"
            ? `скидка ${wiz.value}%`
            : `${wiz.minerName} ×${wiz.value}`;
      const result = await createPromo({
        code: wiz.code!,
        kind: wiz.kind,
        amountGold: wiz.kind === "gold" ? wiz.value! : 0,
        discountPercent: wiz.kind === "discount" ? wiz.value! : 0,
        minerId: wiz.kind === "miner" ? wiz.minerId! : 0,
        minerQty: wiz.kind === "miner" ? wiz.value! : 1,
        maxUses: uses,
      });
      await ctx.reply(
        `${result}\n\n🎟 <code>${wiz.code}</code> — ${summary} · использований: ${uses === 0 ? "без ограничений" : uses}`,
        { parse_mode: "HTML" },
      );
      return;
    }

    const pending = pendingEdits.get(ctx.chat.id);
    if (pending) {
      const value = Number(ctx.message.text.trim().replace(",", "."));
      if (!Number.isFinite(value) || value <= 0) {
        await ctx.reply("Нужно положительное число. Попробуйте ещё раз:");
        return;
      }
      pendingEdits.delete(ctx.chat.id);
      const [m] = await db
        .select()
        .from(minersTable)
        .where(eq(minersTable.id, pending.minerId))
        .limit(1);
      if (!m) {
        await ctx.reply("Майнер не найден.");
        return;
      }
      if (pending.action === "price") {
        // Lifetime cap follows price: cap = price × 1.2.
        const lifetimeCap = Math.round(value * 1.2);
        await db
          .update(minersTable)
          .set({ price: value, lifetimeCap })
          .where(eq(minersTable.id, m.id));
        await ctx.reply(
          `✅ ${m.name}: цена ${value} ₽, лимит добычи ${lifetimeCap} ₽.`,
        );
      } else {
        await db
          .update(minersTable)
          .set({ incomePerHour: value })
          .where(eq(minersTable.id, m.id));
        await ctx.reply(
          `✅ ${m.name}: доходность ${value} ₽/час (действует и для уже купленных).`,
        );
      }
      const view = await minerDetailView(m.id);
      if (view) {
        await ctx.reply(view.text, { parse_mode: "HTML", reply_markup: view.kb });
      }
      return;
    }
    await ctx.reply("Нажмите /start — меню, или ℹ️ Команды для списка команд.");
  });

  bot.on("message", async (ctx) => {
    await ctx.reply("Нажмите /start — меню, или ℹ️ Команды для списка команд.");
  });

  bot.catch((err) => {
    logger.error({ err: err.error }, "admin bot error");
  });

  return bot;
}
