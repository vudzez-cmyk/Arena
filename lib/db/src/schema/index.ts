// Export your models here. Add one export per file
// export * from "./posts";
//
// Each model/table should ideally be split into different files.
// Each model/table should define a Drizzle table, insert schema, and types:
//
//   import { pgTable, text, serial } from "drizzle-orm/pg-core";
//   import { createInsertSchema } from "drizzle-zod";
//   import { z } from "zod/v4";
//
//   export const postsTable = pgTable("posts", {
//     id: serial("id").primaryKey(),
//     title: text("title").notNull(),
//   });
//
//   export const insertPostSchema = createInsertSchema(postsTable).omit({ id: true });
//   export type InsertPost = z.infer<typeof insertPostSchema>;
//   export type Post = typeof postsTable.$inferSelect;

export * from "./giveaways";
export * from "./participants";
export * from "./winners";
export * from "./tasks";
export * from "./payments";
export * from "./players";
export * from "./cooperation";
export * from "./miners";
export * from "./withdrawals";
export * from "./promos";
export * from "./adminChats";
export * from "./arena";
export * from "./matchExtras";
export * from "./queue";
export * from "./support";