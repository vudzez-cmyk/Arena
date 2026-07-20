import { Link } from "wouter"
import { useQueryClient } from "@tanstack/react-query"
import {
  ArrowRight,
  Trophy,
  Swords,
  Users,
  Crown,
  Ticket,
  Crosshair,
  Target,
  Gamepad2,
  ChevronRight,
  Star,
  Flame,
  Gift
} from "lucide-react"
import { useGetMe, useListTournaments, useGetMyActiveMatches, useClaimDaily, getGetMeQueryKey } from "@workspace/api-client-react"
import { formatGold, cn } from "@/lib/utils"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { motion } from "framer-motion"
import { useToast } from "@/hooks/use-toast"
import arenaHero from "@/assets/arena-hero.jpg"
import passHero from "@/assets/pass-hero.jpg"

export default function Home() {
  const queryClient = useQueryClient()
  const { toast } = useToast()
  
  const { data: me, isLoading } = useGetMe()
  const { data: tournamentData, isLoading: isLoadingTournaments } = useListTournaments()
  const { data: activeMatchesData } = useGetMyActiveMatches()
  const claimDaily = useClaimDaily()

  const tournaments = tournamentData?.tournaments || []
  const activeTournaments = tournaments.filter(t => t.status === "open" || t.status === "live")
  const activeMatches = activeMatchesData?.matches || []

  const participations = me?.participations || 0;
  const wins = me?.wins || 0;
  const winrate = participations > 0 ? Math.round((wins / participations) * 100) : 0;

  const handleClaimDaily = () => {
    claimDaily.mutate(undefined, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() })
        toast({ title: `Ежедневная награда получена!`, description: `+${me?.dailyReward} ₽` })
      },
      onError: (err: any) => {
        toast({ title: "Ошибка", description: err.error || "Не удалось забрать награду", variant: "destructive" })
      }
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
            <div className="absolute inset-0 bg-cover bg-center opacity-60 mix-blend-overlay" style={{ backgroundImage: `url(${arenaHero})` }} />
            <div className="absolute inset-0 bg-gradient-to-t from-card via-card/90 to-card/40" />
            
            <div className="relative z-10 flex flex-col gap-5">
              <div className="flex items-center gap-4">
                <div className="relative">
                  {me.avatar ? (
                    <img src={me.avatar} alt="Avatar" className="h-16 w-16 rounded-2xl object-cover ring-2 ring-primary/50" />
                  ) : (
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-primary text-2xl font-black text-primary-foreground">
                      {me.username?.charAt(0).toUpperCase() || 'U'}
                    </div>
                  )}
                  {me.verified && (
                    <div className="absolute -bottom-1.5 -right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-primary ring-2 ring-card shadow-sm">
                      <svg className="h-3.5 w-3.5 text-primary-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={4}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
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
                  <div className="text-[10px] font-bold text-white/60 mb-1 flex items-center justify-center gap-1"><Target className="w-3 h-3 text-primary"/> К/Д</div>
                  <div className="font-display text-lg font-black">{me.kd != null ? me.kd.toFixed(2) : "0.00"}</div>
                </div>
                <div className="rounded-xl bg-black/40 px-2 py-3 text-center border border-white/5 backdrop-blur-md">
                  <div className="text-[10px] font-bold text-white/60 mb-1 flex items-center justify-center gap-1"><Trophy className="w-3 h-3 text-primary"/> ПОБЕДЫ</div>
                  <div className="font-display text-lg font-black">{me.wins || 0}</div>
                </div>
                <div className="rounded-xl bg-black/40 px-2 py-3 text-center border border-white/5 backdrop-blur-md">
                  <div className="text-[10px] font-bold text-white/60 mb-1 flex items-center justify-center gap-1"><Crosshair className="w-3 h-3 text-primary"/> ИГРЫ</div>
                  <div className="font-display text-lg font-black">{me.participations || 0}</div>
                </div>
                <div className="rounded-xl bg-black/40 px-2 py-3 text-center border border-white/5 backdrop-blur-md">
                  <div className="text-[10px] font-bold text-white/60 mb-1 flex items-center justify-center gap-1"><Crown className="w-3 h-3 text-primary"/> ВИНРЕЙТ</div>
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
                    <span className="text-[10px] font-black text-primary uppercase tracking-wider mb-1">ОЖИДАЕТ ДЕЙСТВИЯ</span>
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
          <div className="absolute inset-0 bg-cover bg-center opacity-20" style={{ backgroundImage: `url(${passHero})` }} />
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

      {/* Tournaments */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-black flex items-center gap-2 text-white uppercase sticker-text">
            <Swords className="h-5 w-5 text-primary" /> ОТКРЫТЫЕ ТУРНИРЫ
          </h2>
        </div>

        {isLoadingTournaments ? (
          <div className="space-y-3">
            <Skeleton className="h-32 w-full rounded-3xl" />
            <Skeleton className="h-32 w-full rounded-3xl" />
          </div>
        ) : activeTournaments.length > 0 ? (
          <div className="grid gap-3">
            {activeTournaments.map((t) => (
              <Link key={t.id} href={`/tournament/${t.id}`}>
                <Card className={cn(
                  "group relative overflow-hidden rounded-3xl border-border p-4 transition-all hover:border-primary/50 hover:shadow-[0_0_15px_rgba(255,140,0,0.15)] bg-card",
                  t.status === "live" && "border-primary/50 bg-primary/5",
                  t.joined && "ring-2 ring-primary/30"
                )}>
                  <div className="relative z-10 flex flex-col gap-3">
                    <div className="flex items-start justify-between">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className={cn(
                            "inline-flex items-center rounded-lg px-2 py-0.5 text-xs font-black uppercase",
                            t.format === '5v5' ? "bg-primary/20 text-primary border border-primary/20" : "bg-secondary text-secondary-foreground border border-border/50"
                          )}>
                            {t.format === '5v5' ? (
                              <><Users className="mr-1 h-3 w-3" /> 5v5</>
                            ) : (
                              <><Swords className="mr-1 h-3 w-3" /> 1v1</>
                            )}
                          </span>
                          {t.entryFee > 0 && (
                            <span className="text-[10px] font-black text-white bg-destructive/80 border border-destructive px-2 py-0.5 rounded-md uppercase shadow-sm">Взнос: {t.entryFee} ₽</span>
                          )}
                          {t.status === 'live' && (
                            <span className="text-[10px] font-black text-primary uppercase animate-pulse-slow">LIVE</span>
                          )}
                        </div>
                        <h3 className="font-display text-lg font-black leading-tight uppercase text-white">
                          {t.title}
                        </h3>
                      </div>
                      {t.joined && (
                        <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/20 text-primary">
                          <Crown className="h-4 w-4" />
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between mt-1">
                      <div className="flex flex-col">
                        <span className="text-[10px] font-bold text-muted-foreground uppercase">ПРИЗ</span>
                        <span className="font-black text-primary text-sm">
                          {t.prizePool > 0 ? `💰 ${t.prizePool} ₽` : t.prize}
                        </span>
                      </div>
                      
                      {t.status === 'open' ? (
                        <div className="flex flex-col items-end">
                          <span className="text-[10px] font-bold text-muted-foreground uppercase">МЕСТА</span>
                          <span className="font-bold text-sm tabular-nums text-white">
                            {t.filled} / {t.size}
                          </span>
                        </div>
                      ) : (
                        <div className="flex items-center text-sm font-black text-primary uppercase">
                          СЕТКА <ArrowRight className="ml-1 h-4 w-4 group-hover:translate-x-1 transition-transform" />
                        </div>
                      )}
                    </div>

                    {t.status === 'open' && (
                      <div className="h-2 w-full bg-secondary rounded-full overflow-hidden mt-1">
                        <div 
                          className="h-full bg-primary transition-all duration-1000 rounded-full" 
                          style={{ width: `${Math.min(100, (t.filled / t.size) * 100)}%` }}
                        />
                      </div>
                    )}
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        ) : (
          <Card className="flex flex-col items-center rounded-3xl border-dashed py-10 text-center border-border bg-card shadow-none">
            <div className="mb-3 rounded-2xl bg-secondary/50 p-3 text-muted-foreground">
              <Trophy className="h-7 w-7" />
            </div>
            <p className="font-black uppercase text-white">Нет активных турниров</p>
            <p className="text-sm text-muted-foreground px-4 mt-1 font-medium">Загляните позже, новые турниры появляются регулярно.</p>
          </Card>
        )}
      </section>
    </div>
  )
}