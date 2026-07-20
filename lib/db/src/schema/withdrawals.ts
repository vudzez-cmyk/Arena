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

// Gold withdrawal requests (fulfilled via game-skin marketplace sales).
export const withdrawalsTable = pgTable("withdrawals", {
  id: serial("id").primaryKey(),
  playerId: integer("player_id").notNull(),
  amountGold: numeric("amount_gold", { mode: "number" }).notNull(),
  method: text("method").notNull().default("skin"),
  // Repurposed to hold the name of the game skin/item the player listed.
  destination: text("destination").notNull().default(""),
  // Data URL (base64) screenshot proof of the marketplace listing.
  screenshot: text("screenshot").notNull().default(""),
  status: text("status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const insertWithdrawalSchema = createInsertSchema(withdrawalsTable).omit({
  id: true,
  createdAt: true,
});
export type InsertWithdrawal = z.infer<typeof insertWithdrawalSchema>;
export type Withdrawal = typeof withdrawalsTable.$inferSelect;
