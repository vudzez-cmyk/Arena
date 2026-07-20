import {
  pgTable,
  serial,
  text,
  integer,
  numeric,
  boolean,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Promo codes created by admins.
// kind: "gold" (credit Gold) | "miner" (grant miner units) | "discount"
// (one-time % discount on the player's next miner purchase).
export const promoCodesTable = pgTable("promo_codes", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  kind: text("kind").notNull(),
  amountGold: numeric("amount_gold", { mode: "number" }).notNull().default(0),
  minerId: integer("miner_id").notNull().default(0),
  minerQty: integer("miner_qty").notNull().default(1),
  discountPercent: numeric("discount_percent", { mode: "number" })
    .notNull()
    .default(0),
  // 0 = unlimited uses.
  maxUses: integer("max_uses").notNull().default(0),
  usedCount: integer("used_count").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// One redemption per player per code.
export const promoRedemptionsTable = pgTable(
  "promo_redemptions",
  {
    id: serial("id").primaryKey(),
    promoId: integer("promo_id").notNull(),
    playerId: integer("player_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [unique("promo_redemptions_promo_player_unique").on(t.promoId, t.playerId)],
);

export const insertPromoCodeSchema = createInsertSchema(promoCodesTable).omit({
  id: true,
});
export type InsertPromoCode = z.infer<typeof insertPromoCodeSchema>;
export type PromoCode = typeof promoCodesTable.$inferSelect;
export type PromoRedemption = typeof promoRedemptionsTable.$inferSelect;

// Purchase log: every miner purchase, for admin stats.
export const purchasesTable = pgTable("purchases", {
  id: serial("id").primaryKey(),
  playerId: integer("player_id").notNull(),
  minerId: integer("miner_id").notNull(),
  quantity: integer("quantity").notNull().default(1),
  // Actual money paid (after discount), in ₽.
  pricePaid: numeric("price_paid", { mode: "number" }).notNull(),
  discountPercent: numeric("discount_percent", { mode: "number" })
    .notNull()
    .default(0),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type Purchase = typeof purchasesTable.$inferSelect;
