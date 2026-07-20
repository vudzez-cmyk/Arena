import {
  pgTable,
  serial,
  text,
  integer,
  numeric,
  timestamp,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const winnersTable = pgTable("winners", {
  id: serial("id").primaryKey(),
  giveawayId: integer("giveaway_id").notNull(),
  giveawayTitle: text("giveaway_title").notNull(),
  prizeImage: text("prize_image").notNull(),
  username: text("username").notNull(),
  avatar: text("avatar").notNull().default(""),
  prizeValue: numeric("prize_value", { mode: "number" }).notNull().default(0),
  commitHash: text("commit_hash").notNull(),
  wonAt: timestamp("won_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertWinnerSchema = createInsertSchema(winnersTable).omit({
  id: true,
  wonAt: true,
});
export type InsertWinner = z.infer<typeof insertWinnerSchema>;
export type Winner = typeof winnersTable.$inferSelect;
