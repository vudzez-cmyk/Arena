import { useCallback, useEffect, useState } from "react"
import { Link, useLocation } from "wouter"
import { useQueryClient } from "@tanstack/react-query"
import {
  ArrowRight,
  Trophy,
  Swords,
  Crown,
  Ticket,
  Crosshair,
  Target,
  Gamepad2,
  ChevronRight,
  Star,
  Flame,
  Gift,
  Loader2,
  X,
  Zap,
} from "lucide-react"
import {
  useGetMe,
  useGetMyActiveMatches,
  useClaimDaily,
  getGetMeQueryKey,
} from "@workspace/api-client-react"
import { cn } from "@/lib/utils"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { motion } from "framer-motion"
import { useToast } from "@/hooks/use-toast"
import arenaHero from "@/assets/arena-hero.jpg"
import passHero from "@/assets/pass-hero.jpg"

// ── Minimal typed fetch helper that piggybacks on the Telegram initData auth ──

type TgWindow = Window & {
  Telegram?: { WebApp?: { initData?: string } }
}

async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const tg = (window as TgWindow).Telegram?.WebApp
  const headers: Record<string, string> = { "Content-Type": "application/json" }
  if (tg?.initData) headers["Authorization"] = `Bearer ${tg.initData}`
  const res = await fetch(path, { ...options, headers: { ...headers, ...options?.headers } })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw Object.assign(new Error(body.error || "Ошибка сервера"), { data: body })
  }
  return res.json() as Promise<T>
}

type QueueStatus = {
  inQueue: boolean
  joinedAt: string | null
  totalInQueue: number
}

export default function Home() {
  const [, setLocation] = useLocation()
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const { data: me, isLoading } = useGetMe()
  const { data: activeMatchesData, refetch: refetchMatches } = useGetMyActiveMatches()
  const claimDaily = useClaimDaily()

  const activeMatches = activeMatchesData?.matches || []
  const participations = me?.participations || 0
  const wins = me?.wins || 0
  const winrate = participations > 0 ? Math.round((wins / participations) * 100) : 0

  // ── Queue state ────────────────────────────────────────────────────────────

  const [queueStatus, setQueueStatus] = useState<QueueStatus | null>(null)
  const [isQueueLoading, setIsQueueLoading] = useState(false)
  const [queueSeconds, setQueueSeconds] = useState(0)

  const fetchQueueStatus = useCallback(async () => {
    try {
      const data = await apiFetch<QueueStatus>("/api/queue")
      setQueueStatus(data)
    } catch {
      // silently ignore
    }
  }, [])

  // Initial queue status fetch
  useEffect(() => {
    fetchQueueStatus()
  }, [fetchQueueStatus])

  // Poll every 3 s while in queue; also check for a newly created match
  useEffect(() => {
    if (!queueStatus?.inQueue) {
      setQueueSeconds(0)
      return
    }
    const id = setInterval(async () => {
      await fetchQueueStatus()
      const prev = activeMatches.length
      const res = await refetchMatches()
      const next = res.data?.matches?.length ?? 0
      if (next > prev) {
        // New match found — jump straight to it
        const newMatch = res.data?.matches?.[0]
        if (newMatch) setLocation(`/match/${newMatch.id}`)
      }
    }, 3000)
    return () => clearInterval(id)
  }, [queueStatus?.inQueue, activeMatches.length, fetchQueueStatus, refetchMatches, setLocation])

  // Increment the display timer while searching
  useEffect(() => {
    if (!queueStatus?.inQueue) {
      setQueueSeconds(0)
      return
    }
    const start = queueStatus.joinedAt
      ? Math.floor((Date.now() - new Date(queueStatus.joinedAt).getTime()) / 1000)
      : 0
    setQueueSeconds(start)
    const id = setInterval(() => setQueueSeconds((s) => s + 1), 1000)
    return () => clearInterval(id)
  }, [queueStatus?.inQueue, queueStatus?.joinedAt])

  const fmtTime = (s: number) => {
    const m = Math.floor(s / 60)
    const sec = s % 60
    return `${m}:${sec.toString().padStart(2, "0")}`
  }

  const handleJoinQueue = async () => {
    setIsQueueLoading(true)
    try {
      const data = await apiFetch<{ ok: boolean; matched: boolean; matchId: number | null }>(
        "/api/queue/join",
        { method: "POST" },
      )
      if (data.matched && data.matchId) {
        setLocation(`/match/${data.matchId}`)
      } else {
        await fetchQueueStatus()
      }
    } catch (err: unknown) {
      const msg = (err as { data?: { error?: string } })?.data?.error || "Не удалось войти в очередь"
      toast({ title: "Ошибка", description: msg, variant: "destructive" })
    } finally {
      setIsQueueLoading(false)
    }
  }

  const handleLeaveQueue = async () => {
    setIsQueueLoading(true)
    try {
      await apiFetch("/api/queue/leave", { method: "POST" })
      setQueueStatus((prev) => (prev ? { ...prev, inQueue: false, joinedAt: null } : null))
    } catch {
      // silently ignore
    } finally {
      setIsQueueLoading(false)
    }
  }

  const handleClaimDaily = () => {
    claimDaily.mutate(undefined, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() })
        toast({ title: "Ежедневная награда получена!", description: `+${me?.dailyReward} ₽` })
      },
      onError: (err: unknown) => {
        const msg = (err as { error?: string })?.error || "Не удалось забрать награду"
        toast({ title: "Ошибка", description: msg, variant: "destructive" })
      },
    })
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-6 sm:py-8 space-y-8">

      {/* Daily Reward Banner */}
      {!isLoading && me && (
        <Card className="rounded-3xl border-primary/30 bg-card shadow-sm p-4 relative overflow-hidden flex items-center justify-between gap-4">
          <div className="absolute inset-0 bg-gradient-to-r from-primary/10 to-transparent pointer-events-none" />
          <div className="relative z-10 flex flex-col gap-1">
            <h3 className="font-display font-black text-white uppercase flex items-center gap-1.5">
              <Gift className="w-4 h-4 text-primary" />
              {me.dailyAvailable ? `Ежедневная награда: +${me.dailyReward} ₽` : "Награда получена"}
            </h3>
            {me.dailyAvailable ? (
              <span className="text-xs font-bold text-primary flex items-center gap-1">
                <Flame className="w-3.5 h-3.5" /> Серия: {me.dailyStreak} дней
              </span>
            ) : (
              <span className="text-xs font-medium text-muted-foreground">
                Возвращайтесь завтра, чтобы продолжить серию ({me.dailyStreak} 🔥)
              </span>
            )}
          </div>
          {me.dailyAvailable && (
            <Button
              onClick={handleClaimDaily}
              disabled={claimDaily.isPending}
              className="relative z-10 rounded-xl font-black bg-primary text-primary-foreground hover:bg-primary/90 uppercase h-10 px-4"
            >
              Забрать
            </Button>
          )}
        </Card>
      )}

      {/* Hero Stats Card */}
      {isLoading || !me ? (
        <Skeleton className="h-44 w-full rounded-3xl" />
      ) : (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
        >
          <Card className="relative overflow-hidden rounded-3xl border-none p-6 text-white shadow-lg">
            <div
              className="absolute inset-0 bg-cover bg-center opacity-60 mix-blend-overlay"
              style={{ backgroundImage: `url(${arenaHero})` }}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-card via-card/90 to-card/40" />

            <div className="relative z-10 flex flex-col gap-5">
              <div className="flex items-center gap-4">
                <div className="relative">
                  {me.avatar ? (
                    <img
                      src={me.avatar}
                      alt="Avatar"
                      className="h-16 w-16 rounded-2xl object-cover ring-2 ring-primary/50"
                    />
                  ) : (
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-primary text-2xl font-black text-primary-foreground">
                      {me.username?.charAt(0).toUpperCase() || "U"}
                    </div>
                  )}
                  {me.verified && (
                    <div className="absolute -bottom-1.5 -right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-primary ring-2 ring-card shadow-sm">
                      <svg
                        className="h-3.5 w-3.5 text-primary-foreground"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={4}
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                  )}
                </div>
                <div className="flex-1">
                  <h1 className="font-display text-2xl font-black sticker-text text-white">
                    {me.registered ? me.gameNickname : me.username}
                  </h1>
                  <div className="flex items-center gap-3">
                    {me.registered && (
                      <span className="text-sm font-mono text-white/60">ID: {me.gameId}</span>
                    )}
                    <span className="flex items-center gap-1 text-sm font-black text-primary uppercase bg-primary/10 px-2 py-0.5 rounded-md">
                      <Star className="w-3.5 h-3.5" /> {me.rating || 1000}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2">
                <div className="rounded-xl bg-black/40 px-2 py-3 text-center border border-white/5 backdrop-blur-md">
                  <div className="text-[10px] font-bold text-white/60 mb-1 flex items-center justify-center gap-1">
                    <Target className="w-3 h-3 text-primary" /> К/Д
                  </div>
                  <div className="font-display text-lg font-black">
                    {me.kd != null ? me.kd.toFixed(2) : "0.00"}
                  </div>
                </div>
                <div className="rounded-xl bg-black/40 px-2 py-3 text-center border border-white/5 backdrop-blur-md">
                  <div className="text-[10px] font-bold text-white/60 mb-1 flex items-center justify-center gap-1">
                    <Trophy className="w-3 h-3 text-primary" /> ПОБЕДЫ
                  </div>
                  <div className="font-display text-lg font-black">{me.wins || 0}</div>
                </div>
                <div className="rounded-xl bg-black/40 px-2 py-3 text-center border border-white/5 backdrop-blur-md">
                  <div className="text-[10px] font-bold text-white/60 mb-1 flex items-center justify-center gap-1">
                    <Crosshair className="w-3 h-3 text-primary" /> ИГРЫ
                  </div>
                  <div className="font-display text-lg font-black">{me.participations || 0}</div>
                </div>
                <div className="rounded-xl bg-black/40 px-2 py-3 text-center border border-white/5 backdrop-blur-md">
                  <div className="text-[10px] font-bold text-white/60 mb-1 flex items-center justify-center gap-1">
                    <Crown className="w-3 h-3 text-primary" /> ВИНРЕЙТ
                  </div>
                  <div className="font-display text-lg font-black">{winrate}%</div>
                </div>
              </div>
            </div>
          </Card>
        </motion.div>
      )}

      {/* Active Matches */}
      {activeMatches.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-xl font-black flex items-center gap-2 text-white uppercase sticker-text">
            <Gamepad2 className="h-5 w-5 text-primary" /> МОИ МАТЧИ
          </h2>
          <div className="grid gap-3">
            {activeMatches.map((m) => (
              <Link key={m.id} href={`/match/${m.id}`}>
                <Card className="relative overflow-hidden rounded-2xl border-primary/50 bg-primary/5 p-4 transition-all hover:bg-primary/10 shadow-[0_0_15px_rgba(255,140,0,0.15)] flex items-center justify-between cursor-pointer">
                  <div className="flex flex-col">
                    <span className="text-[10px] font-black text-primary uppercase tracking-wider mb-1">
                      ОЖИДАЕТ ДЕЙСТВИЯ
                    </span>
                    <h3 className="font-bold text-white text-sm">Матч #{m.id}</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">{m.tournamentTitle}</p>
                  </div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                    <ChevronRight className="h-5 w-5" />
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Arena Pass Entry */}
      <Link href="/pass">
        <Card className="relative overflow-hidden flex items-center gap-4 rounded-3xl border-border p-4 transition-all hover:scale-[1.02] active:scale-[0.98] shadow-sm bg-card">
          <div
            className="absolute inset-0 bg-cover bg-center opacity-20"
            style={{ backgroundImage: `url(${passHero})` }}
          />
          <div className="absolute inset-0 bg-gradient-to-r from-card to-card/50 mix-blend-multiply" />
          <div className="relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-primary/20 to-primary/5 text-primary border border-primary/20">
            <Ticket className="h-6 w-6" />
          </div>
          <div className="relative z-10 flex-1">
            <h3 className="font-display font-black text-foreground uppercase">Battle Pass</h3>
            <p className="text-xs text-muted-foreground font-medium">Боевые задачи и награды</p>
          </div>
          <ArrowRight className="relative z-10 h-5 w-5 text-primary" />
        </Card>
      </Link>

      {/* FACEIT 1v1 Queue */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-black flex items-center gap-2 text-white uppercase sticker-text">
          <Swords className="h-5 w-5 text-primary" /> БЫСТРЫЙ МАТЧ
        </h2>

        {queueStatus?.inQueue ? (
          /* ── Searching card ─────────────────────────────────────────── */
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.25 }}
          >
            <Card className="relative overflow-hidden rounded-3xl border-primary/60 bg-primary/5 p-6 shadow-[0_0_30px_rgba(255,140,0,0.2)]">
              {/* animated gradient pulse */}
              <div className="absolute inset-0 rounded-3xl overflow-hidden pointer-events-none">
                <motion.div
                  className="absolute inset-0 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent"
                  animate={{ x: ["0%", "100%", "0%"] }}
                  transition={{ duration: 3, repeat: Infinity, ease: "linear" }}
                />
              </div>

              <div className="relative z-10 flex flex-col items-center gap-5 py-2">
                <div className="flex items-center gap-3">
                  <div className="relative">
                    <Loader2 className="h-8 w-8 text-primary animate-spin" />
                    <div className="absolute inset-0 rounded-full bg-primary/20 blur-sm" />
                  </div>
                  <div>
                    <p className="font-display font-black text-xl text-white uppercase">
                      Поиск противника…
                    </p>
                    <p className="text-sm text-primary font-bold tabular-nums">
                      {fmtTime(queueSeconds)}
                    </p>
                  </div>
                </div>

                {(queueStatus.totalInQueue ?? 0) > 0 && (
                  <p className="text-xs text-muted-foreground">
                    В очереди: {queueStatus.totalInQueue} игр.
                  </p>
                )}

                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleLeaveQueue}
                  disabled={isQueueLoading}
                  className="rounded-xl border-destructive/50 text-destructive hover:bg-destructive/10 font-bold uppercase gap-2"
                >
                  <X className="h-4 w-4" />
                  Отменить поиск
                </Button>
              </div>
            </Card>
          </motion.div>
        ) : (
          /* ── Idle / Find Match card ─────────────────────────────────── */
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25 }}
          >
            <Card
              className={cn(
                "group relative overflow-hidden rounded-3xl border-border bg-card p-6 transition-all",
                "hover:border-primary/40 hover:shadow-[0_0_20px_rgba(255,140,0,0.12)]",
              )}
            >
              <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-transparent pointer-events-none" />

              <div className="relative z-10 flex flex-col gap-5">
                {/* header */}
                <div className="flex items-start justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center rounded-lg px-2 py-0.5 text-xs font-black uppercase bg-secondary text-secondary-foreground border border-border/50">
                        <Swords className="mr-1 h-3 w-3" /> 1v1
                      </span>
                      <span className="inline-flex items-center rounded-lg px-2 py-0.5 text-xs font-black uppercase bg-primary/10 text-primary border border-primary/20">
                        <Zap className="mr-1 h-3 w-3" /> FACEIT
                      </span>
                    </div>
                    <h3 className="font-display text-lg font-black leading-tight uppercase text-white">
                      Случайный соперник
                    </h3>
                  </div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary/10 text-primary border border-primary/20">
                    <Crosshair className="h-5 w-5" />
                  </div>
                </div>

                {/* stats row */}
                <div className="flex items-center justify-between">
                  <div className="flex flex-col">
                    <span className="text-[10px] font-bold text-muted-foreground uppercase">
                      ОЧЕРЕДЬ
                    </span>
                    <span className="font-black text-primary text-sm">
                      {queueStatus?.totalInQueue != null
                        ? `${queueStatus.totalInQueue} онлайн`
                        : "—"}
                    </span>
                  </div>
                  <div className="flex flex-col items-end">
                    <span className="text-[10px] font-bold text-muted-foreground uppercase">ФОРМАТ</span>
                    <span className="font-bold text-sm text-white">Standoff 2 · 1v1</span>
                  </div>
                </div>

                {/* CTA */}
                <Button
                  onClick={handleJoinQueue}
                  disabled={isQueueLoading || !me?.registered}
                  className="w-full rounded-2xl h-12 font-display font-black text-base uppercase bg-primary text-primary-foreground hover:bg-primary/90 shadow-[0_4px_20px_rgba(255,140,0,0.3)] transition-all gap-2"
                >
                  {isQueueLoading ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <>
                      <Swords className="h-5 w-5" />
                      {me?.registered ? "Найти матч" : "Укажите ник в профиле"}
                    </>
                  )}
                </Button>
              </div>
            </Card>
          </motion.div>
        )}
      </section>
    </div>
  )
}
