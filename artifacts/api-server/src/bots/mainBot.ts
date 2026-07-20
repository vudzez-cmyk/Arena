import path from "node:path";
import fs from "node:fs";
import { Bot, InputFile } from "grammy";
import type { InlineKeyboardButton, InlineKeyboardMarkup } from "grammy/types";
import { logger } from "../lib/logger";
import {
  welcome,
  ABOUT,
  FAQ,
  TERMS,
  SUPPORT_PROMPT,
  SUPPORT_SENT,
  BTN,
} from "./content";

// Public HTTPS URL of the mini app. Telegram requires HTTPS for web_app buttons.
export function miniAppUrl(): string {
  const explicit = process.env["MINI_APP_URL"];
  if (explicit) return explicit;
  const devDomain = process.env["REPLIT_DEV_DOMAIN"];
  if (devDomain) return `https://${devDomain}/`;
  return "";
}

// Welcome banner shipped alongside the server. In development the process
// runs from artifacts/api-server, in production from the workspace root —
// try both locations and fall back to no image if neither exists.
function findWelcomeImage(): string | null {
  const candidates = [
    path.resolve(process.cwd(), "assets/welcome.jpg"),
    path.resolve(process.cwd(), "artifacts/api-server/assets/welcome.jpg"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}
const WELCOME_IMAGE = findWelcomeImage();

// Bot API 9.4 button styles: "success" = green, "danger" = red,
// omitted = default (white/grey depending on the user's theme).
function mainMenu(): InlineKeyboardMarkup {
  const url = miniAppUrl();
  const rows: InlineKeyboardButton[][] = [];
  if (url) {
    rows.push([{ text: BTN.open, web_app: { url }, style: "success" }]);
  }
  rows.push([
    { text: BTN.about, callback_data: "about" },
    { text: BTN.faq, callback_data: "faq", style: "danger" },
  ]);
  rows.push([{ text: BTN.terms, callback_data: "terms" }]);
  rows.push([{ text: BTN.support, callback_data: "support" }]);
  return { inline_keyboard: rows };
}

function closeMenu(): InlineKeyboardMarkup {
  return { inline_keyboard: [[{ text: BTN.close, callback_data: "close" }]] };
}

// notifyAdmins delivers a support ticket to the operators (admin bot).
// Returns true if at least one operator received it.
export function createMainBot(
  token: string,
  notifyAdmins?: (text: string) => Promise<boolean>,
): Bot {
  const bot = new Bot(token);

  const userName = (ctx: { from?: { first_name?: string; username?: string } }) =>
    ctx.from?.first_name || ctx.from?.username || "Друг";

  // Users who pressed "Поддержка" and whose next message becomes a ticket.
  const awaitingSupport = new Set<number>();

  bot.command("start", async (ctx) => {
    const text = welcome(userName(ctx));
    // Never let a missing/broken image kill /start — fall back to text.
    if (WELCOME_IMAGE) {
      try {
        await ctx.replyWithPhoto(new InputFile(WELCOME_IMAGE), {
          caption: text,
          parse_mode: "HTML",
          reply_markup: mainMenu(),
        });
        return;
      } catch (err) {
        logger.warn({ err }, "welcome photo failed — sending text instead");
      }
    }
    await ctx.reply(text, { parse_mode: "HTML", reply_markup: mainMenu() });
  });

  const sections: Record<string, string> = {
    about: ABOUT,
    faq: FAQ,
    terms: TERMS,
  };

  bot.on("callback_query:data", async (ctx) => {
    const data = ctx.callbackQuery.data;
    await ctx.answerCallbackQuery();

    if (data === "close") {
      await ctx.deleteMessage().catch(() => undefined);
      return;
    }

    if (data === "support") {
      if (ctx.from) awaitingSupport.add(ctx.from.id);
      await ctx.reply(SUPPORT_PROMPT, { parse_mode: "HTML" });
      return;
    }

    const text = sections[data];
    if (text) {
      await ctx.reply(text, { parse_mode: "HTML", reply_markup: closeMenu() });
    }
  });

  bot.on("message:text", async (ctx) => {
    const from = ctx.from;
    if (awaitingSupport.has(from.id)) {
      awaitingSupport.delete(from.id);
      const who = from.username ? `@${from.username}` : from.first_name;
      const ticket = [
        "🎫 Новый тикет в поддержку",
        `От: ${who} (ID: ${from.id})`,
        "",
        ctx.message.text,
      ].join("\n");
      const delivered = notifyAdmins ? await notifyAdmins(ticket) : false;
      if (delivered) {
        await ctx.reply(SUPPORT_SENT);
      } else {
        logger.warn({ userId: from.id }, "support ticket not delivered — no operators configured");
        await ctx.reply(
          "⚠️ Поддержка временно недоступна. Попробуйте позже.",
        );
      }
      return;
    }
    await ctx.reply("Нажмите /start, чтобы открыть меню 👇");
  });

  bot.catch((err) => {
    logger.error({ err: err.error }, "main bot error");
  });

  return bot;
}
