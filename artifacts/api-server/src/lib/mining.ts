import { eq } from "drizzle-orm";
import {
  db,
  playersTable,
  userMinersTable,
  minersTable,
  type Player,
  type Miner,
  type UserMiner,
} from "@workspace/db";
import { GetMeResponse } from "@workspace/api-zod";
import { dailyInfo } from "./dailyReward";

export type OwnedEntry = { um: UserMiner; miner: Miner };

// Minimal executor interface satisfied by both the base db and a transaction,
// so the read helpers can run inside or outside a transaction.
export type Executor = Pick<typeof db, "select">;

export const round2 = (n: number) => Math.round(n * 100) / 100;

export async function loadPlayerById(
  id: number,
  exec: Executor = db,
): Promise<Player | null> {
  const [player] = await exec
    .select()
    .from(playersTable)
    .where(eq(playersTable.id, id))
    .limit(1);
  return player ?? null;
}

export async function loadOwned(
  playerId: number,
  exec: Executor = db,
): Promise<OwnedEntry[]> {
  const owned = await exec
    .select()
    .from(userMinersTable)
    .where(eq(userMinersTable.playerId, playerId));
  if (owned.length === 0) return [];
  const catalog = await exec.select().from(minersTable);
  const byId = new Map(catalog.map((m) => [m.id, m]));
  const result: OwnedEntry[] = [];
  for (const um of owned) {
    const miner = byId.get(um.minerId);
    if (miner) result.push({ um, miner });
  }
  return result;
}

/** Nominal (uncapped) hourly rate of an owned stack. */
export function stackRate(e: OwnedEntry): number {
  return e.um.quantity * e.miner.incomePerHour;
}

/** Total lifetime Gold an owned stack can ever produce (0 cap = uncapped). */
export function stackCap(e: OwnedEntry): number {
  return e.miner.lifetimeCap > 0
    ? e.um.quantity * e.miner.lifetimeCap
    : Infinity;
}

export type Accrual = {
  /** Total Gold produced since lastAccrualAt, capped per stack. */
  totalPending: number;
  /** userMiner.id -> Gold this stack produced in the interval (capped). */
  perStack: Map<number, number>;
  /** Hourly rate of stacks still producing AFTER the interval (for live tick). */
  activeIncomePerHour: number;
};

/**
 * Compute capped accrual since `lastAccrualAtMs`. Each stack produces at its
 * hourly rate but never beyond its remaining lifetime cap, at which point it
 * stops contributing income. Pure/idempotent on reads (nothing persisted).
 */
export function accrue(
  owned: OwnedEntry[],
  lastAccrualAtMs: number,
  nowMs: number,
): Accrual {
  const elapsedHours = Math.max(0, (nowMs - lastAccrualAtMs) / 3_600_000);
  let totalPending = 0;
  let activeIncomePerHour = 0;
  const perStack = new Map<number, number>();
  for (const e of owned) {
    const rate = stackRate(e);
    const remaining = Math.max(0, stackCap(e) - e.um.producedGold);
    const produced = Math.min(rate * elapsedHours, remaining);
    perStack.set(e.um.id, produced);
    totalPending += produced;
    // Still earning only if capacity remains after this interval.
    if (remaining - produced > 1e-9) activeIncomePerHour += rate;
  }
  return { totalPending, perStack, activeIncomePerHour };
}

// Executor that can also write — satisfied by a transaction handle.
export type WriteExecutor = Pick<typeof db, "select" | "update">;

/**
 * Persist an interval's capped production onto each owned stack. Call inside the
 * same transaction that settles the player's balance and resets lastAccrualAt,
 * so producedGold and goldBalance advance together.
 */
export async function persistProduced(
  tx: WriteExecutor,
  owned: OwnedEntry[],
  accrual: Accrual,
): Promise<void> {
  for (const e of owned) {
    const produced = accrual.perStack.get(e.um.id) ?? 0;
    if (produced <= 0) continue;
    // Store the exact (unrounded) increment so total produced across stacks
    // stays in lockstep with the gold credited to the balance from the same
    // per-stack values. Rounding happens only at display time (buildMeState).
    await tx
      .update(userMinersTable)
      .set({ producedGold: e.um.producedGold + produced })
      .where(eq(userMinersTable.id, e.um.id));
  }
}

export function buildMeState(
  player: Player,
  owned: OwnedEntry[],
  incomePerHour: number,
  goldBalance: number,
  nowMs: number,
) {
  return GetMeResponse.parse({
    username: player.username,
    avatar: player.avatar,
    level: player.level,
    levelLabel: player.levelLabel,
    goldBalance: round2(goldBalance),
    incomePerHour,
    minerCount: owned.reduce((s, e) => s + e.um.quantity, 0),
    totalSpent: player.totalSpent,
    referralCode: player.referralCode,
    referredBy: player.referredBy,
    referralCount: player.referralCount,
    referralEarned: player.referralEarned,
    serverTime: new Date(nowMs).toISOString(),
    discountPercent: player.discountPercent,
    ...(() => {
      const d = dailyInfo(player.lastDailyAt, player.dailyStreak, new Date(nowMs));
      return {
        dailyAvailable: d.available,
        dailyStreak: player.dailyStreak,
        dailyReward: d.reward,
      };
    })(),
    miners: owned
      .slice()
      .sort((a, b) => a.miner.sortOrder - b.miner.sortOrder)
      .map((e) => ({
        minerId: e.miner.id,
        code: e.miner.code,
        name: e.miner.name,
        rarity: e.miner.rarity,
        rarityLabel: e.miner.rarityLabel,
        incomePerHour: e.miner.incomePerHour,
        lifetimeCap: e.miner.lifetimeCap,
        producedGold: round2(e.um.producedGold),
        image: e.miner.image,
        accent: e.miner.accent,
        quantity: e.um.quantity,
      })),
  });
}
