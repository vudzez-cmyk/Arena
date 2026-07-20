import { InlineKeyboard } from "grammy";
import { eq, asc, desc, inArray, sql } from "drizzle-orm";
import {
  db,
  tournamentsTable,
  tournamentEntriesTable,
  matchesTable,
} from "@workspace/db";
import { entryLabels, setMatchWinner } from "../lib/arena";

// Admin-bot views for judging TOBDO ARENA tournaments.

export async function tournamentsView(): Promise<{
  text: string;
  kb: InlineKeyboard;
}> {
  const list = await db
    .select()
    .from(tournamentsTable)
    .where(inArray(tournamentsTable.status, ["open", "live"]))
    .orderBy(desc(tournamentsTable.id));
  const counts = await db
    .select({
      tournamentId: tournamentEntriesTable.tournamentId,
      n: sql<number>`count(*)::int`,
    })
    .from(tournamentEntriesTable)
    .groupBy(tournamentEntriesTable.tournamentId);
  const countBy = new Map(counts.map((c) => [c.tournamentId, c.n]));

  const lines = ["🏆 <b>Турниры</b>", ""];
  const kb = new InlineKeyboard();
  if (list.length === 0) lines.push("Активных турниров нет.");
  for (const t of list) {
    const n = countBy.get(t.id) ?? 0;
    const st = t.status === "open" ? `набор ${n}/${t.size}` : "🔴 идёт";
    lines.push(`#${t.id} ${t.title} — ${st}`);
    if (t.status === "live") kb.text(`⚖️ #${t.id} судить`, `trn:${t.id}`).row();
  }
  kb.text("🔄 Обновить", "tournaments").row().text("⬅️ Меню", "menu");
  return { text: lines.join("\n"), kb };
}

export async function tournamentJudgeView(
  tournamentId: number,
): Promise<{ text: string; kb: InlineKeyboard } | null> {
  const [t] = await db
    .select()
    .from(tournamentsTable)
    .where(eq(tournamentsTable.id, tournamentId));
  if (!t) return null;
  const matches = await db
    .select()
    .from(matchesTable)
    .where(eq(matchesTable.tournamentId, tournamentId))
    .orderBy(asc(matchesTable.round), asc(matchesTable.position));
  const ids = new Set<number>();
  for (const m of matches) {
    if (m.entryA) ids.add(m.entryA);
    if (m.entryB) ids.add(m.entryB);
  }
  const labels = await entryLabels([...ids]);
  const name = (id: number | null) =>
    id ? (labels.get(id)?.name ?? "—") : "—";

  const lines = [`⚖️ <b>${t.title}</b> (#${t.id})`, ""];
  const kb = new InlineKeyboard();
  const rounds = Math.log2(t.size);
  for (let r = 1; r <= rounds; r++) {
    const rm = matches.filter((m) => m.round === r);
    lines.push(r === rounds ? "<b>Финал</b>" : `<b>Раунд ${r}</b>`);
    for (const m of rm) {
      const done = m.status === "done";
      const mark = done
        ? ` — ✅ ${name(m.winnerEntry)}`
        : m.entryA && m.entryB
          ? " — ⏳"
          : "";
      lines.push(`${name(m.entryA)} vs ${name(m.entryB)}${mark}`);
      if (!done && m.entryA && m.entryB) {
        kb.text(`🏅 ${name(m.entryA)}`, `mwin:${m.id}:${m.entryA}`)
          .text(`🏅 ${name(m.entryB)}`, `mwin:${m.id}:${m.entryB}`)
          .row();
      }
    }
    lines.push("");
  }
  lines.push("Нажмите на победителя, чтобы записать результат.");
  kb.text("🔄 Обновить", `trn:${t.id}`).row().text("⬅️ К турнирам", "tournaments");
  return { text: lines.join("\n"), kb };
}

/** Handle mwin:<matchId>:<entryId>. Returns error text or null. */
export async function judgeMatch(
  matchId: number,
  entryId: number,
): Promise<string | null> {
  if (!Number.isInteger(matchId) || !Number.isInteger(entryId))
    return "Некорректные данные";
  return setMatchWinner(matchId, entryId);
}
