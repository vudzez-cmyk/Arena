import { logger } from "./logger";

// Bridge between HTTP routes and the Telegram bots. startBots() registers a
// sender; when bots are disabled (dev) notifications are just logged.
type Sender = (telegramId: string, text: string) => Promise<void>;

let sender: Sender | null = null;

export function registerPlayerNotifier(fn: Sender): void {
  sender = fn;
}

// Admin-bot bridge: bots/index.ts registers a function that fans a message
// out to all admin chats.
type AdminSender = (text: string) => Promise<boolean>;

let adminSender: AdminSender | null = null;

export function registerAdminNotifier(fn: AdminSender): void {
  adminSender = fn;
}

export async function notifyAdmins(text: string): Promise<void> {
  if (!adminSender) {
    logger.info("notifyAdmins skipped (bots disabled)");
    return;
  }
  try {
    await adminSender(text);
  } catch (err) {
    logger.warn({ err }, "failed to notify admins");
  }
}

export async function notifyPlayer(
  telegramId: string,
  text: string,
): Promise<void> {
  if (!telegramId) return;
  if (!sender) {
    logger.info({ telegramId }, "notifyPlayer skipped (bots disabled)");
    return;
  }
  try {
    await sender(telegramId, text);
  } catch (err) {
    logger.warn({ err, telegramId }, "failed to notify player");
  }
}

// Channel bridge: when TELEGRAM_CHANNEL_ID is configured, the main bot posts
// public announcements (tournament champions etc.) into the channel.
type ChannelPoster = (text: string) => Promise<void>;

let channelPoster: ChannelPoster | null = null;

export function registerChannelPoster(fn: ChannelPoster): void {
  channelPoster = fn;
}

export async function postToChannel(text: string): Promise<void> {
  if (!channelPoster) return;
  try {
    await channelPoster(text);
  } catch (err) {
    logger.warn({ err }, "failed to post to channel");
  }
}
