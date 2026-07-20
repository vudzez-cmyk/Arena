import {
  pgTable,
  serial,
  text,
  integer,
  numeric,
  timestamp,
  boolean,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const playersTable = pgTable("players", {
  id: serial("id").primaryKey(),
  // Telegram user id (as string). Empty for the legacy/dev demo player.
  telegramId: text("telegram_id").notNull().default("").unique(),
  username: text("username").notNull(),
  avatar: text("avatar").notNull().default(""),
  points: numeric("points", { mode: "number" }).notNull().default(0),
  level: text("level").notNull().default("bronze"),
  levelLabel: text("level_label").notNull().default("Новичок"),
  participations: integer("participations").notNull().default(0),
  wins: integer("wins").notNull().default(0),
  totalSpent: numeric("total_spent", { mode: "number" }).notNull().default(0),
  activityProgress: numeric("activity_progress", { mode: "number" })
    .notNull()
    .default(0),
  activityGoal: numeric("activity_goal", { mode: "number" })
    .notNull()
    .default(500),
  // --- REST Mining: passive Gold economy ---
  // goldBalance is the settled balance; pending gold since lastAccrualAt is
  // computed on the fly from owned miners' income rate.
  goldBalance: numeric("gold_balance", { mode: "number" }).notNull().default(0),
  lastAccrualAt: timestamp("last_accrual_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  // One-time % discount on the next miner purchase (from a promo code).
  discountPercent: numeric("discount_percent", { mode: "number" })
    .notNull()
    .default(0),
  referralCode: text("referral_code").notNull().default(""),
  // Referral code the player redeemed (who invited them); empty until entered.
  referredBy: text("referred_by").notNull().default(""),
  referralCount: integer("referral_count").notNull().default(0),
  referralEarned: numeric("referral_earned", { mode: "number" })
    .notNull()
    .default(0),
  // --- TOBDO ARENA ---
  gameId: text("game_id").notNull().default(""), // Standoff 2 game ID
  gameNickname: text("game_nickname").notNull().default(""),
  verified: boolean("verified").notNull().default(false), // галочка
  passPremium: boolean("pass_premium").notNull().default(false), // арена-пропуск куплен
  // Self-reported K/D from Standoff 2 (shown in player stats).
  kd: numeric("kd", { mode: "number" }).notNull().default(0),
  // Tracked game stats (accumulated from finished matches).
  rating: integer("rating").notNull().default(1000),
  kills: integer("kills").notNull().default(0),
  deaths: integer("deaths").notNull().default(0),
  assists: integer("assists").notNull().default(0),
  losses: integer("losses").notNull().default(0),
  favoriteGame: text("favorite_game").notNull().default("Standoff 2"),
  // Daily login reward tracking.
  lastDailyAt: timestamp("last_daily_at", { withTimezone: true }),
  dailyStreak: integer("daily_streak").notNull().default(0),
});

export const insertPlayerSchema = createInsertSchema(playersTable).omit({
  id: true,
});
export type InsertPlayer = z.infer<typeof insertPlayerSchema>;
export type Player = typeof playersTable.$inferSelect;
