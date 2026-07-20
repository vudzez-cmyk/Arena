import * as React from "react"
import { useParams, Link } from "wouter"
import { useGetPlayerProfile } from "@workspace/api-client-react"
import { Loader2, ArrowLeft, Activity, Star, Gamepad2, Swords } from "lucide-react"
import { cn, formatDate } from "@/lib/utils"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { RankBadge } from "@/lib/rank"

export default function PlayerProfile() {
  const { id } = useParams()
  const playerId = Number(id)
  const { data: p, isLoading, error } = useGetPlayerProfile(playerId)

  if (isLoading) {
    return (
      <div className="flex min-h-[80vh] items-center justify-center">
        <Loader2 className="h-10 w-10 animate-spin text-primary" />
      </div>
    )
  }

  if (error || !p) {
    return (
      <div className="flex min-h-[80vh] flex-col items-center justify-center text-center px-4">
        <h2 className="text-xl font-bold mb-2">Игрок не найден</h2>
        <Button variant="outline" onClick={() => window.history.back()} className="rounded-xl mt-4">Назад</Button>
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-6 sm:py-8 space-y-8">
      <Button variant="ghost" size="sm" onClick={() => window.history.back()} className="h-8 rounded-xl px-2 text-muted-foreground hover:text-white -ml-2 mb-2">
        <ArrowLeft className="w-4 h-4 mr-1.5" /> Назад
      </Button>

      {/* Identity */}
      <Card className="relative overflow-hidden flex flex-col items-center gap-4 rounded-3xl border-none p-6 shadow-xl bg-card">
        <div className="absolute inset-0 bg-gradient-to-br from-primary/10 to-transparent pointer-events-none" />
        
        <div className="relative h-24 w-24 overflow-hidden rounded-2xl ring-4 ring-card shadow-lg">
          {p.avatar ? (
            <img src={p.avatar} alt="Avatar" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-primary text-4xl font-black text-primary-foreground">
              {p.nickname.charAt(0).toUpperCase()}
            </div>
          )}
          {p.verified && (
            <div className="absolute -bottom-2 -right-2 flex h-8 w-8 items-center justify-center rounded-full bg-primary ring-4 ring-card shadow-sm z-10">
              <svg className="h-4 w-4 text-primary-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={4}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
            </div>
          )}
        </div>
        
        <div className="text-center z-10 flex flex-col items-center">
          <h1 className="font-display text-2xl font-black sticker-text text-white uppercase">
            {p.nickname}
          </h1>
          {p.favoriteGame && (
            <span className="mt-1.5 flex items-center gap-1.5 text-xs font-bold text-muted-foreground bg-secondary/50 px-2 py-0.5 rounded-md">
              <Gamepad2 className="w-3.5 h-3.5" /> {p.favoriteGame}
            </span>
          )}
        </div>
      </Card>

      {/* Stats Board */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-black flex items-center gap-2 sticker-text text-white uppercase">
          <Activity className="h-5 w-5 text-primary" /> СТАТИСТИКА
        </h2>
        <Card className="rounded-3xl border-border bg-card p-4 shadow-sm">
          <div className="grid grid-cols-3 gap-3 mb-4">
            <div className="bg-secondary/40 p-3 rounded-2xl border border-border/50 text-center flex flex-col items-center justify-center">
              <span className="text-[10px] font-bold text-muted-foreground uppercase block mb-1">РЕЙТИНГ</span>
              <div className="font-display font-black text-xl text-primary flex items-center justify-center gap-1"><Star className="w-4 h-4" /> {p.rating || 1000}</div>
              <RankBadge rating={p.rating || 1000} className="mt-1" />
            </div>
            <div className="bg-secondary/40 p-3 rounded-2xl border border-border/50 text-center flex flex-col items-center justify-center">
              <span className="text-[10px] font-bold text-muted-foreground uppercase block mb-1">WIN RATE</span>
              <span className="font-display font-black text-xl text-white">{p.winrate || 0}%</span>
            </div>
            <div className="bg-secondary/40 p-3 rounded-2xl border border-border/50 text-center flex flex-col items-center justify-center">
              <span className="text-[10px] font-bold text-muted-foreground uppercase block mb-1">K/D</span>
              <span className="font-display font-black text-xl text-white">{p.kd != null ? p.kd.toFixed(2) : "0.00"}</span>
            </div>
          </div>
          
          <div className="grid grid-cols-3 gap-y-3 gap-x-2 text-center text-sm font-medium border-t border-border/50 pt-4">
            <div>
              <span className="block text-[10px] font-bold text-muted-foreground uppercase mb-0.5">Убийства</span>
              <span className="text-white">{p.kills || 0}</span>
            </div>
            <div>
              <span className="block text-[10px] font-bold text-muted-foreground uppercase mb-0.5">Смерти</span>
              <span className="text-white">{p.deaths || 0}</span>
            </div>
            <div>
              <span className="block text-[10px] font-bold text-muted-foreground uppercase mb-0.5">Ассисты</span>
              <span className="text-white">{p.assists || 0}</span>
            </div>
            
            <div>
              <span className="block text-[10px] font-bold text-muted-foreground uppercase mb-0.5 mt-2 text-green-500">Победы</span>
              <span className="text-white">{p.wins || 0}</span>
            </div>
            <div>
              <span className="block text-[10px] font-bold text-muted-foreground uppercase mb-0.5 mt-2">Матчи</span>
              <span className="text-white">{(p.wins || 0) + (p.losses || 0)}</span>
            </div>
            <div>
              <span className="block text-[10px] font-bold text-muted-foreground uppercase mb-0.5 mt-2 text-red-500">Поражения</span>
              <span className="text-white">{p.losses || 0}</span>
            </div>
          </div>
        </Card>
      </section>

      {/* Match History */}
      {p.matches && p.matches.length > 0 && (
        <section className="space-y-4">
          <h2 className="font-display text-xl font-black flex items-center gap-2 sticker-text text-white uppercase">
            <Swords className="h-5 w-5 text-primary" /> ПОСЛЕДНИЕ МАТЧИ
          </h2>
          <div className="grid gap-3">
            {p.matches.slice(0, 10).map(m => (
              <Link key={m.matchId} href={`/match/${m.matchId}`}>
                <Card className="p-3 rounded-2xl border-border bg-card shadow-sm flex items-center justify-between hover:bg-secondary/20 transition-colors cursor-pointer">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <span className={cn("text-[10px] font-black uppercase px-2 py-0.5 rounded-md", m.won ? "bg-green-500/20 text-green-500" : "bg-red-500/20 text-red-500")}>
                        {m.won ? "Победа" : "Поражение"}
                      </span>
                      <span className="text-xs font-bold text-white uppercase">Матч #{m.matchId}</span>
                    </div>
                    <span className="text-[10px] text-muted-foreground">{formatDate(m.createdAt)}</span>
                  </div>
                  
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className="text-xs font-bold text-white flex items-center gap-1 justify-end">
                        {m.mvp && <Star className="h-3 w-3 text-primary" />}
                        K/D/A: {m.kills}/{m.deaths}/{m.assists}
                      </div>
                      <div className="text-[10px] text-muted-foreground">Урон: {m.damage}</div>
                    </div>
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
