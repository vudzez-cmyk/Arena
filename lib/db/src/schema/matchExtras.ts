import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

// Per-player stats recorded for a finished match (parsed from the final
// screenshot or entered by an admin).
export const matchStatsTable = pgTable(
  "match_stats",
  {
    id: serial("id").primaryKey(),
    matchId: integer("match_id").notNull(),
    playerId: integer("player_id").notNull(),
    kills: integer("kills").notNull().default(0),
    deaths: integer("deaths").notNull().default(0),
    assists: integer("assists").notNull().default(0),
    mvp: boolean("mvp").notNull().default(false),
    damage: integer("damage").notNull().default(0),
    won: boolean("won").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [unique().on(t.matchId, t.playerId)],
);

// Anti-cheat check: each player must upload a game screenshot (SS) and a
// screenshot-manager / processes screenshot (MS) before the match can start.
export const matchChecksTable = pgTable(
  "match_checks",
  {
    id: serial("id").primaryKey(),
    matchId: integer("match_id").notNull(),
    playerId: integer("player_id").notNull(),
    ssImage: text("ss_image").notNull().default(""),
    msImage: text("ms_image").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [unique().on(t.matchId, t.playerId)],
);

// Private chat between match opponents. playerId is null for admin messages.
export const matchMessagesTable = pgTable("match_messages", {
  id: serial("id").primaryKey(),
  matchId: integer("match_id").notNull(),
  playerId: integer("player_id"),
  text: text("text").notNull().default(""),
  image: text("image").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type MatchStats = typeof matchStatsTable.$inferSelect;
export type MatchCheck = typeof matchChecksTable.$inferSelect;
export type MatchMessage = typeof matchMessagesTable.$inferSelect;

// Platform-wide global chat. playerId NULL = administration message.
export const globalMessagesTable = pgTable("global_messages", {
  id: serial("id").primaryKey(),
  playerId: integer("player_id"),
  text: text("text").notNull().default(""),
  image: text("image").notNull().default(""),
  pinned: boolean("pinned").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
