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

export const participantsTable = pgTable("participants", {
  id: serial("id").primaryKey(),
  giveawayId: integer("giveaway_id").notNull(),
  username: text("username").notNull(),
  avatar: text("avatar").notNull().default(""),
  ticketCount: integer("ticket_count").notNull().default(1),
  amount: numeric("amount", { mode: "number" }).notNull().default(0),
  isSelf: text("is_self").notNull().default("false"),
  joinedAt: timestamp("joined_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const insertParticipantSchema = createInsertSchema(
  participantsTable,
).omit({ id: true, joinedAt: true });
export type InsertParticipant = z.infer<typeof insertParticipantSchema>;
export type Participant = typeof participantsTable.$inferSelect;
