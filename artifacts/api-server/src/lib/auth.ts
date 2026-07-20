import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { eq } from "drizzle-orm";
import { db, playersTable, type Player } from "@workspace/db";
import { logger } from "./logger";

// --- Telegram Mini App auth -------------------------------------------------
// The frontend sends `Authorization: Bearer <initData>` where initData is the
// signed query string Telegram injects into the mini app. We verify the HMAC
// with the bot token, then find-or-create the player by their Telegram id.
// New players start empty: 0 Gold, no miners.

const MAX_AGE_SECONDS = 24 * 60 * 60;

type TgUser = {
  id: number;
  first_name?: string;
  username?: string;
  photo_url?: string;
};

export function verifyInitData(initData: string, botToken: string): TgUser | null {
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    if (!hash) return null;
    params.delete("hash");
    const dataCheckString = [...params.entries()]
      .map(([k, v]) => `${k}=${v}`)
      .sort()
      .join("\n");
    const secretKey = crypto
      .createHmac("sha256", "WebAppData")
      .update(botToken)
      .digest();
    const expected = crypto
      .createHmac("sha256", secretKey)
      .update(dataCheckString)
      .digest("hex");
    const ok =
      expected.length === hash.length &&
      crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(hash));
    if (!ok) return null;

    const authDate = Number(params.get("auth_date") ?? 0);
    if (!authDate || Date.now() / 1000 - authDate > MAX_AGE_SECONDS) return null;

    const userRaw = params.get("user");
    if (!userRaw) return null;
    const user = JSON.parse(userRaw) as TgUser;
    if (!user || typeof user.id !== "number") return null;
    return user;
  } catch {
    return null;
  }
}

function makeReferralCode(): string {
  return `TB-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

async function findOrCreatePlayer(user: TgUser): Promise<Player> {
  const telegramId = String(user.id);
  const [existing] = await db
    .select()
    .from(playersTable)
    .where(eq(playersTable.telegramId, telegramId))
    .limit(1);
  if (existing) return existing;

  const username = user.username || user.first_name || `user${telegramId}`;
  const [created] = await db
    .insert(playersTable)
    .values({
      telegramId,
      username,
      avatar: user.photo_url ?? "",
      goldBalance: 0,
      referralCode: makeReferralCode(),
    })
    .onConflictDoNothing({ target: playersTable.telegramId })
    .returning();
  if (created) {
    logger.info({ telegramId, username }, "new player registered");
    return created;
  }
  // Lost a concurrent insert race — fetch the winner.
  const [row] = await db
    .select()
    .from(playersTable)
    .where(eq(playersTable.telegramId, telegramId))
    .limit(1);
  return row!;
}

// Dev fallback (browser preview outside Telegram): use the seeded demo player.
async function demoPlayer(): Promise<Player | null> {
  const [row] = await db
    .select()
    .from(playersTable)
    .where(eq(playersTable.telegramId, ""))
    .limit(1);
  return row ?? null;
}

declare global {
  namespace Express {
    interface Request {
      player?: Player;
    }
  }
}

export async function playerAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const header = req.headers.authorization ?? "";
    const initData = header.startsWith("Bearer ") ? header.slice(7) : "";
    const botToken = process.env["TELEGRAM_BOT_TOKEN"] ?? "";

    if (initData && botToken) {
      const user = verifyInitData(initData, botToken);
      if (user) {
        req.player = await findOrCreatePlayer(user);
        next();
        return;
      }
      res.status(401).json({ error: "Не удалось подтвердить Telegram-аккаунт" });
      return;
    }

    // No initData: demo fallback ONLY in the local workspace preview —
    // never in any deployment (Replit sets REPLIT_DEPLOYMENT there).
    const isLocalDev =
      process.env["NODE_ENV"] !== "production" &&
      !process.env["REPLIT_DEPLOYMENT"];
    if (isLocalDev) {
      const demo = await demoPlayer();
      if (demo) {
        req.player = demo;
        next();
        return;
      }
    }
    res.status(401).json({ error: "Откройте приложение через Telegram" });
  } catch (err) {
    logger.error({ err }, "playerAuth failed");
    res.status(500).json({ error: "Ошибка авторизации" });
  }
}
