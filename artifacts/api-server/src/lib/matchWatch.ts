import { eq, inArray, sql } from "drizzle-orm";
import {
  db,
  matchesTable,
  matchChecksTable,
  tournamentsTable,
} from "@workspace/db";
import { entryPlayerIds, setMatchWinner, notifyPlayerIds } from "./arena";
import { logger } from "./logger";

// No-show watch: for every fully seeded pending match in a live tournament
// - after REMIND_MS: remind players who have not finished the anticheat check
// - after FORFEIT_MS: if exactly one side passed the check, that side gets a
//   technical win; if neither side did, the match is left for the admins.
const REMIND_MS = 10 * 60 * 1000;
const FORFEIT_MS = 15 * 60 * 1000;
const TICK_MS = 60 * 1000;

let running = false;

async function tick(): Promise<void> {
  const rows = await db
    .select({ m: matchesTable, t: tournamentsTable })
    .from(matchesTable)
    .innerJoin(
      tournamentsTable,
      eq(tournamentsTable.id, matchesTable.tournamentId),
    )
    .where(
      sql`${matchesTable.status} = 'pending'
        AND ${matchesTable.entryA} IS NOT NULL
        AND ${matchesTable.entryB} IS NOT NULL
        AND ${tournamentsTable.status} = 'live'`,
    );
  const now = Date.now();
  for (const { m, t } of rows) {
    // Timers run only from the moment both participants became known.
    if (!m.seededAt) continue;
    const age = now - m.seededAt.getTime();
    if (age < REMIND_MS) continue;
    const sideA = await entryPlayerIds(m.entryA!);
    const sideB = await entryPlayerIds(m.entryB!);
    const checks = await db
      .select()
      .from(matchChecksTable)
      .where(eq(matchChecksTable.matchId, m.id));
    const by = new Map(checks.map((c) => [c.playerId, c]));
    const done = (pid: number) => {
      const c = by.get(pid);
      return !!c && c.ssImage !== "" && c.msImage !== "";
    };
    const readyA = sideA.length > 0 && sideA.every(done);
    const readyB = sideB.length > 0 && sideB.every(done);
    if (readyA && readyB) continue; // playing — nothing to enforce

    if (age >= FORFEIT_MS && readyA !== readyB) {
      // Exactly one side passed the check — technical win.
      const winnerEntry = readyA ? m.entryA! : m.entryB!;
      const err = await setMatchWinner(m.id, winnerEntry);
      if (!err) {
        logger.info({ matchId: m.id }, "technical win awarded (no-show)");
        void notifyPlayerIds(
          [...sideA, ...sideB],
          `⏰ Матч #${m.id} («${t.title}»): соперник не прошёл античит-проверку за 15 минут. Засчитано техническое поражение за неявку.`,
        );
      }
      continue;
    }

    if (!m.reminded) {
      const late = [...sideA, ...sideB].filter((pid) => !done(pid));
      await db
        .update(matchesTable)
        .set({ reminded: true })
        .where(eq(matchesTable.id, m.id));
      if (late.length > 0) {
        void notifyPlayerIds(
          late,
          `⏳ Напоминание: матч #${m.id} («${t.title}») ждёт вас! Загрузите античит-скриншоты в течение 5 минут, иначе будет засчитана неявка.`,
        );
      }
    }
  }
}

export function startMatchWatch(): void {
  setInterval(() => {
    if (running) return;
    running = true;
    tick()
      .catch((err) => logger.warn({ err }, "match watch tick failed"))
      .finally(() => {
        running = false;
      });
  }, TICK_MS);
  logger.info("match no-show watch started");
}
