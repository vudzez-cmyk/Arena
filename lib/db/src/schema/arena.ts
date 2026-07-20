import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  numeric,
  timestamp,
  primaryKey,
} from "drizzle-orm/pg-core";

// --- TOBDO ARENA: Standoff 2 tournaments ---

// Tournaments. For 1v1 `size` = number of players (16/32);
// for 5v5 `size` = number of teams (8). Bracket is generated automatically
// when the tournament fills up.
export const tournamentsTable = pgTable("tournaments", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  format: text("format").notNull(), // '1v1' | '5v5'
  size: integer("size").notNull(), // slots (players or teams), power of 2
  prize: text("prize").notNull().default(""),
  // Paid tournaments: entry fee in coins (0 = free). Prize pool = 80% of
  // collected fees, computed when the bracket is generated.
  entryFee: integer("entry_fee").notNull().default(0),
  prizePool: integer("prize_pool").notNull().default(0),
  status: text("status").notNull().default("open"), // open | live | finished
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

// 5v5 teams.
export const teamsTable = pgTable("teams", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  captainId: integer("captain_id").notNull(),
  inviteCode: text("invite_code").notNull().unique(),
  rating: integer("rating").notNull().default(1000),
  wins: integer("wins").notNull().default(0),
  played: integer("played").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const teamMembersTable = pgTable(
  "team_members",
  {
    teamId: integer("team_id").notNull(),
    playerId: integer("player_id").notNull().unique(), // one team per player
  },
  (t) => [primaryKey({ columns: [t.teamId, t.playerId] })],
);

// A slot in a tournament: a player (1v1) or a team (5v5).
export const tournamentEntriesTable = pgTable("tournament_entries", {
  id: serial("id").primaryKey(),
  tournamentId: integer("tournament_id").notNull(),
  playerId: integer("player_id"), // 1v1
  teamId: integer("team_id"), // 5v5
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// Bracket matches. round 1 = first round; position numbers slots within a
// round. Winner advances to round+1, position floor(position/2).
export const matchesTable = pgTable("matches", {
  id: serial("id").primaryKey(),
  tournamentId: integer("tournament_id").notNull(),
  round: integer("round").notNull(),
  position: integer("position").notNull(),
  entryA: integer("entry_a"),
  entryB: integer("entry_b"),
  winnerEntry: integer("winner_entry"),
  status: text("status").notNull().default("pending"), // pending | done
  // Set once a "hurry up" reminder was sent for this match (no-show watch).
  reminded: boolean("reminded").notNull().default(false),
  // When both entries became known (basis for no-show timers). Round-1
  // matches are seeded at bracket generation; later rounds when the second
  // participant advances into the match.
  seededAt: timestamp("seeded_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// Arena Pass task catalog.
export const passTasksTable = pgTable("pass_tasks", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  title: text("title").notNull(),
  kind: text("kind").notNull(), // join_tournament | play_match | win_match | invite_friend
  goal: integer("goal").notNull().default(1),
  rewardCoins: numeric("reward_coins", { mode: "number" }).notNull().default(0),
  premium: boolean("premium").notNull().default(false), // requires paid pass
  sort: integer("sort").notNull().default(0),
});

export const passProgressTable = pgTable(
  "pass_progress",
  {
    playerId: integer("player_id").notNull(),
    taskId: integer("task_id").notNull(),
    progress: integer("progress").notNull().default(0),
    claimed: boolean("claimed").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.taskId] })],
);

// Paid perks ledger (verify badge, nickname change, arena pass).
export const arenaPurchasesTable = pgTable("arena_purchases", {
  id: serial("id").primaryKey(),
  playerId: integer("player_id").notNull(),
  item: text("item").notNull(), // verify | nickname | pass
  price: numeric("price", { mode: "number" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type Tournament = typeof tournamentsTable.$inferSelect;
export type Team = typeof teamsTable.$inferSelect;
export type TournamentEntry = typeof tournamentEntriesTable.$inferSelect;
export type Match = typeof matchesTable.$inferSelect;
export type PassTask = typeof passTasksTable.$inferSelect;
