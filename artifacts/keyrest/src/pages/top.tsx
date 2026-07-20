import * as React from "react"
import { Link } from "wouter"
import { useGetPlayersLeaderboard, useGetTeamsLeaderboard } from "@workspace/api-client-react"
import { Trophy, Medal, Star, Shield, Users } from "lucide-react"
import { cn } from "@/lib/utils"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { RankBadge } from "@/lib/rank"

export default function Top() {
  const [tab, setTab] = React.useState<'players' | 'teams'>('players')
  const { data: playersData, isLoading: isLoadingP } = useGetPlayersLeaderboard()
  const { data: teamsData, isLoading: isLoadingT } = useGetTeamsLeaderboard()

  const players = playersData?.players || []
  const teams = teamsData?.teams || []

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-6 sm:py-8 space-y-6">
      <div className="flex flex-col items-center mb-8">
        <h1 className="font-display text-3xl font-black uppercase text-white sticker-text flex items-center gap-2">
          <Trophy className="h-8 w-8 text-primary" /> ЗАЛ СЛАВЫ
        </h1>
        <p className="text-muted-foreground font-medium mt-2">Лучшие из лучших на Арене</p>
      </div>

      <div className="flex bg-secondary/50 rounded-2xl p-1 shadow-inner border border-border/50">
        <button
          className={cn("flex-1 py-2.5 text-sm font-black uppercase rounded-xl transition-all", tab === 'players' ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-white")}
          onClick={() => setTab('players')}
        >
          Игроки
        </button>
        <button
          className={cn("flex-1 py-2.5 text-sm font-black uppercase rounded-xl transition-all", tab === 'teams' ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-white")}
          onClick={() => setTab('teams')}
        >
          Команды
        </button>
      </div>

      {tab === 'players' && (
        <div className="space-y-3">
          {isLoadingP ? (
            Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-2xl w-full" />)
          ) : (
            players.map((p: any) => <PlayerRow key={p.id} player={p} />)
          )}
        </div>
      )}

      {tab === 'teams' && (
        <div className="space-y-3">
          {isLoadingT ? (
            Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-2xl w-full" />)
          ) : (
            teams.map((t: any) => <TeamRow key={t.id} team={t} />)
          )}
        </div>
      )}
    </div>
  )
}

function PlayerRow({ player: p }: { player: any }) {
  const isTop3 = p.place <= 3
  const colors = ["text-yellow-400", "text-slate-300", "text-amber-600"]
  const bgColors = ["bg-yellow-400/10 border-yellow-400/30", "bg-slate-300/10 border-slate-300/30", "bg-amber-600/10 border-amber-600/30"]
  
  return (
    <Link href={`/player/${p.id}`}>
      <Card className={cn(
        "flex items-center gap-3 p-3 rounded-2xl border-border bg-card shadow-sm transition-all cursor-pointer",
        isTop3 && bgColors[p.place - 1],
        !isTop3 && "hover:bg-secondary/20"
      )}>
        <div className={cn("w-8 text-center font-display font-black text-lg", isTop3 ? colors[p.place - 1] : "text-muted-foreground")}>
          #{p.place}
        </div>
        
        <div className="relative">
          {p.avatar ? (
            <img src={p.avatar} alt="" className="h-10 w-10 rounded-xl object-cover" />
          ) : (
            <div className="h-10 w-10 rounded-xl bg-secondary flex items-center justify-center font-black">{p.nickname[0]}</div>
          )}
          {p.verified && (
            <div className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary ring-2 ring-card shadow-sm">
              <svg className="h-2.5 w-2.5 text-primary-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={4}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
            </div>
          )}
        </div>

        <div className="flex flex-col flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-bold uppercase text-white truncate text-sm">{p.nickname}</span>
            <RankBadge rating={p.rating || 1000} />
          </div>
          <div className="flex items-center gap-2 text-[10px] text-muted-foreground font-medium mt-0.5">
            <span>К/Д {p.kd != null ? p.kd.toFixed(2) : "0.00"}</span>
            <span>•</span>
            <span>ВР {p.winrate || 0}%</span>
            <span>•</span>
            <span>{p.wins || 0} Поб.</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 px-2 py-1 bg-primary/10 rounded-lg text-primary font-black text-sm uppercase">
          <Star className="w-3.5 h-3.5" /> {p.rating || 1000}
        </div>
      </Card>
    </Link>
  )
}

function TeamRow({ team: t }: { team: any }) {
  const isTop3 = t.place <= 3
  const colors = ["text-yellow-400", "text-slate-300", "text-amber-600"]
  const bgColors = ["bg-yellow-400/10 border-yellow-400/30", "bg-slate-300/10 border-slate-300/30", "bg-amber-600/10 border-amber-600/30"]

  return (
    <Card className={cn(
      "flex items-center gap-3 p-3 rounded-2xl border-border bg-card shadow-sm transition-all",
      isTop3 && bgColors[t.place - 1],
      !isTop3 && "hover:bg-secondary/20"
    )}>
      <div className={cn("w-8 text-center font-display font-black text-lg", isTop3 ? colors[t.place - 1] : "text-muted-foreground")}>
        #{t.place}
      </div>
      
      <div className="flex h-10 w-10 rounded-xl bg-secondary items-center justify-center text-primary font-black">
        <Shield className="h-5 w-5" />
      </div>

      <div className="flex flex-col flex-1 min-w-0">
        <span className="font-bold uppercase text-white truncate text-sm">{t.name}</span>
        <div className="flex items-center gap-2 text-[10px] text-muted-foreground font-medium mt-0.5">
          <span className="flex items-center gap-0.5"><Users className="w-3 h-3" /> {t.tournaments || 0} Турниров</span>
          <span>•</span>
          <span>ВР {t.winrate || 0}%</span>
          <span>•</span>
          <span>{t.wins || 0} Поб.</span>
        </div>
      </div>

      <div className="flex items-center gap-1.5 px-2 py-1 bg-primary/10 rounded-lg text-primary font-black text-sm uppercase">
        <Star className="w-3.5 h-3.5" /> {t.rating || 1000}
      </div>
    </Card>
  )
}
