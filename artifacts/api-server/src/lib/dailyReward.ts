// Daily login reward rules. Claimable once per UTC calendar day; consecutive
// days build a streak that raises the reward: 20 + 5*(streak-1), capped 50 M.
const utcDay = (d: Date) => Math.floor(d.getTime() / 86_400_000);

export function dailyInfo(
  lastDailyAt: Date | null,
  streak: number,
  now: Date,
): { available: boolean; nextStreak: number; reward: number } {
  const today = utcDay(now);
  const last = lastDailyAt ? utcDay(lastDailyAt) : null;
  const available = last === null || last < today;
  const nextStreak = last === today - 1 ? streak + 1 : available ? 1 : streak;
  const reward = Math.min(20 + 5 * (nextStreak - 1), 50);
  return { available, nextStreak, reward };
}
