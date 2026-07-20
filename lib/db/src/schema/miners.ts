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

// Catalog of miner rigs available in the shop.
export const minersTable = pgTable("miners", {
  id: serial("id").primaryKey(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  rarity: text("rarity").notNull().default("common"),
  rarityLabel: text("rarity_label").notNull().default("Обычный"),
  incomePerHour: numeric("income_per_hour", { mode: "number" }).notNull(),
  // Total Gold ONE unit of this miner produces over its lifetime, then it stops
  // (= round(price * 1.2), i.e. price × 2 × course 0.6). 0 = uncapped (legacy).
  lifetimeCap: numeric("lifetime_cap", { mode: "number" }).notNull().default(0),
  price: numeric("price", { mode: "number" }).notNull(),
  currency: text("currency").notNull().default("₽"),
  image: text("image").notNull().default(""),
  accent: text("accent").notNull().default("#6366f1"),
  description: text("description").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  available: boolean("available").notNull().default(true),
});

export const insertMinerSchema = createInsertSchema(minersTable).omit({
  id: true,
});
export type InsertMiner = z.infer<typeof insertMinerSchema>;
export type Miner = typeof minersTable.$inferSelect;

// Miners owned by a player (aggregated by quantity).
export const userMinersTable = pgTable("user_miners", {
  id: serial("id").primaryKey(),
  playerId: integer("player_id").notNull(),
  minerId: integer("miner_id").notNull(),
  quantity: integer("quantity").notNull().default(1),
  // Cumulative Gold this stack has already produced (settled on mutations).
  // A stack stops accruing once producedGold reaches quantity × lifetimeCap.
  producedGold: numeric("produced_gold", { mode: "number" })
    .notNull()
    .default(0),
  purchasedAt: timestamp("purchased_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const insertUserMinerSchema = createInsertSchema(userMinersTable).omit({
  id: true,
});
export type InsertUserMiner = z.infer<typeof insertUserMinerSchema>;
export type UserMiner = typeof userMinersTable.$inferSelect;
