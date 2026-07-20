import {
  pgTable,
  serial,
  integer,
  timestamp,
} from "drizzle-orm/pg-core";

// FACEIT-style matchmaking queue. One row per player currently searching.
export const queueTable = pgTable("queue", {
  id: serial("id").primaryKey(),
  playerId: integer("player_id").notNull().unique(),
  rating: integer("rating").notNull().default(1000),
  joinedAt: timestamp("joined_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type QueueEntry = typeof queueTable.$inferSelect;
