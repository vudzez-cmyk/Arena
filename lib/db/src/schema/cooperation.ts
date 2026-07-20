import { pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const cooperationRequestsTable = pgTable("cooperation_requests", {
  id: serial("id").primaryKey(),
  message: text("message").notNull(),
  contact: text("contact"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const insertCooperationRequestSchema = createInsertSchema(
  cooperationRequestsTable,
).omit({ id: true, createdAt: true });
export type InsertCooperationRequest = z.infer<
  typeof insertCooperationRequestSchema
>;
export type CooperationRequest =
  typeof cooperationRequestsTable.$inferSelect;
