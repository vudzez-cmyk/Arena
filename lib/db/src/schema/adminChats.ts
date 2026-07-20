import { pgTable, bigint } from "drizzle-orm/pg-core";

// Telegram chat IDs of operators who have talked to the admin bot.
// Persisted so support tickets keep arriving after server restarts.
export const adminChatsTable = pgTable("admin_chats", {
  chatId: bigint("chat_id", { mode: "number" }).primaryKey(),
});
