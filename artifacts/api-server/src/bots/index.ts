import { eq, ne } from "drizzle-orm";
import { db, playersTable } from "@workspace/db";
import { logger } from "../lib/logger";
import {
  registerPlayerNotifier,
  registerAdminNotifier,
  registerChannelPoster,
} from "../lib/notify";
import { createMainBot, miniAppUrl } from "./mainBot";
import { createAdminBot, allowedIds, adminChatIds, loadAdminChats } from "./adminBot";
import type { Bot } from "grammy";

// Start both Telegram bots via long polling. Each bot only starts if its
// token secret is present, so the API server runs fine without them.
export function startBots(): void {
  // Telegram allows only ONE polling instance per bot. Once the app is
  // published, the production deployment owns the bots; the dev workspace
  // must not compete with it (409 Conflict kills polling on both sides).
  // Set DEV_BOTS=1 in development to test bots locally (stop prod first).
  const isProduction = !!process.env["REPLIT_DEPLOYMENT"];
  if (!isProduction && process.env["DEV_BOTS"] !== "1") {
    logger.info(
      "Telegram bots disabled in development (production deployment owns polling; set DEV_BOTS=1 to override)",
    );
    return;
  }
  const mainToken = process.env["TELEGRAM_BOT_TOKEN"];
  const adminToken = process.env["TELEGRAM_ADMIN_BOT_TOKEN"];

  let mainBot: Bot | undefined;

  // Broadcast a message from the main bot to every registered player.
  const broadcast = async (
    text: string,
  ): Promise<{ sent: number; failed: number }> => {
    if (!mainBot) return { sent: 0, failed: 0 };
    const players = await db
      .select({ telegramId: playersTable.telegramId })
      .from(playersTable)
      .where(ne(playersTable.telegramId, ""));
    let sent = 0;
    let failed = 0;
    for (const p of players) {
      try {
        await mainBot.api.sendMessage(Number(p.telegramId), text);
        sent++;
      } catch {
        failed++; // user blocked the bot etc.
      }
      // Stay well under Telegram's ~30 msg/sec limit.
      await new Promise((r) => setTimeout(r, 50));
    }
    return { sent, failed };
  };

  // Start polling and keep retrying forever: a 409 Conflict (another instance
  // still holds getUpdates, e.g. during a redeploy overlap) must not kill the
  // bot permanently — the other side releases the lock within seconds.
  const startWithRetry = (bot: Bot, label: string, onStart: () => void): void => {
    void (async () => {
      for (;;) {
        try {
          await bot.start({ onStart });
          return; // stopped intentionally
        } catch (err) {
          logger.warn({ err }, `${label} polling failed — retrying in 15s`);
          await new Promise((r) => setTimeout(r, 15_000));
        }
      }
    })();
  };

  let adminBot: Bot | undefined;
  if (adminToken) {
    adminBot = createAdminBot(adminToken, broadcast);
    void loadAdminChats();
    startWithRetry(adminBot, "admin bot", () =>
      logger.info("admin Telegram bot polling"),
    );
  } else {
    logger.warn("TELEGRAM_ADMIN_BOT_TOKEN not set — admin bot disabled");
  }

  // Support tickets from the main bot are delivered to every operator via the
  // admin bot: numeric IDs from ADMIN_TELEGRAM_IDS plus any allow-listed admin
  // (by username) who has already talked to the admin bot. Note: each operator
  // must press /start on the admin bot at least once (Telegram rule).
  const notifyAdmins = async (text: string): Promise<boolean> => {
    if (!adminBot) return false;
    const targets = new Set<number>(adminChatIds);
    for (const entry of allowedIds()) {
      if (/^\d+$/.test(entry)) targets.add(Number(entry));
    }
    let delivered = false;
    for (const id of targets) {
      try {
        await adminBot.api.sendMessage(id, text);
        delivered = true;
      } catch (err) {
        logger.warn({ err, adminId: id }, "failed to deliver ticket to admin");
      }
    }
    return delivered;
  };

  registerAdminNotifier(notifyAdmins);

  if (mainToken) {
    mainBot = createMainBot(mainToken, notifyAdmins);
    // Arena notifications (bracket ready, opponent assigned) go through
    // the main bot.
    registerPlayerNotifier(async (telegramId, text) => {
      await mainBot!.api.sendMessage(Number(telegramId), text);
    });
    // Public channel announcements (champions etc.) when configured.
    const channelId = process.env["TELEGRAM_CHANNEL_ID"];
    if (channelId) {
      registerChannelPoster(async (text) => {
        await mainBot!.api.sendMessage(channelId, text);
      });
    }
    startWithRetry(mainBot, "main bot", () =>
      logger.info({ miniApp: miniAppUrl() }, "main Telegram bot polling"),
    );
  } else {
    logger.warn("TELEGRAM_BOT_TOKEN not set — main bot disabled");
  }
}
