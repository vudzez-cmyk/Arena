import {
  pgTable,
  serial,
  text,
  integer,
  numeric,
  boolean,
  timestamp,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const giveawaysTable = pgTable("giveaways", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  prizeImage: text("prize_image").notNull(),
  media: text("media").array().notNull().default([]),
  ticketPrice: numeric("ticket_price", { mode: "number" }).notNull(),
  currency: text("currency").notNull().default("₽"),
  ticketsSold: integer("tickets_sold").notNull().default(0),
  participantCount: integer("participant_count").notNull().default(0),
  totalPot: numeric("total_pot", { mode: "number" }).notNull().default(0),
  prizeValue: numeric("prize_value", { mode: "number" }).notNull().default(0),
  status: text("status").notNull().default("active"),
  mode: text("mode").notNull().default("fixed"),
  isNew: boolean("is_new").notNull().default(false),
  drawAt: timestamp("draw_at", { withTimezone: true }),
  winnerUsername: text("winner_username"),
  commitHash: text("commit_hash"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const insertGiveawaySchema = createInsertSchema(giveawaysTable).omit({
  id: true,
  createdAt: true,
});
export type InsertGiveaway = z.infer<typeof insertGiveawaySchema>;
export type Giveaway = typeof giveawaysTable.$inferSelect;
