import * as React from "react";
import { useParams, Link } from "wouter";
import { useGetTournament, useJoinTournament, useLeaveTournament, getGetTournamentQueryKey, getListTournamentsQueryKey, getGetMeQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Users, Swords, Trophy, Crown, X, ArrowLeft, ShieldAlert, Crosshair, Medal } from "lucide-react";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export default function Tournament() {
  const { id } = useParams();
  const tournamentId = parseInt(id || "0", 10);
  const { data: t, isLoading } = useGetTournament(tournamentId, {
    query: { enabled: !!tournamentId, queryKey: getGetTournamentQueryKey(tournamentId) }
  });
  
  const queryClient = useQueryClient();
  const { toast } = useToast();
  
  const joinMutation = useJoinTournament();
  const leaveMutation = useLeaveTournament();
  
  const [confirmJoin, setConfirmJoin] = React.useState(false);

  if (isLoading || !t) {
    return (
      <div className="flex h-[80vh] items-center justify-center">
        <Loader2 className="h-10 w-10 animate-spin text-primary" />
      </div>
    );
  }

  const is5v5 = t.format === '5v5';
  
  const finalRound = Math.log2(t.size);
  const finalMatch = t.matches.find(m => m.round === finalRound);
  const championId = t.status === 'finished' ? finalMatch?.winner : null;
  const championEntry = championId ? t.entries.find(e => e.id === championId) : null;

  const handleJoin = () => {
    if (t.entryFee > 0 && !confirmJoin) {
      setConfirmJoin(true);
      return;
    }
    
    joinMutation.mutate({ id: tournamentId }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetTournamentQueryKey(tournamentId) });
        queryClient.invalidateQueries({ queryKey: getListTournamentsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
        setConfirmJoin(false);
        toast({ title: "Вы присоединились к турниру!" });
      },
      onError: (err: any) => {
        setConfirmJoin(false);
        toast({ title: "Ошибка", description: err.error || "Не удалось войти", variant: "destructive" });
      }
    });
  };

  const handleLeave = () => {
    leaveMutation.mutate({ id: tournamentId }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetTournamentQueryKey(tournamentId) });
        queryClient.invalidateQueries({ queryKey: getListTournamentsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
        toast({ title: "Вы покинули турнир" });
      },
      onError: (err: any) => {
        toast({ title: "Ошибка", description: err.error || "Не удалось выйти", variant: "destructive" });
      }
    });
  };

  return (
    <div className="flex flex-col min-h-full pb-8">
      {/* Hero Header */}
      <div className="relative bg-card px-4 py-6 border-b shadow-sm overflow-hidden z-10">
        <div className="absolute right-0 top-0 h-48 w-48 bg-primary/5 blur-3xl pointer-events-none rounded-full" />
        
        <div className="relative z-10 space-y-4">
          <Link href="/" className="inline-flex items-center text-sm font-semibold text-muted-foreground hover:text-foreground mb-2">
            <ArrowLeft className="mr-1 h-4 w-4" /> Назад
          </Link>

          <div className="flex items-center flex-wrap gap-2">
            <span className={cn(
              "inline-flex items-center rounded-lg px-2.5 py-1 text-xs font-bold",
              is5v5 ? "bg-primary/10 text-primary" : "bg-secondary/10 text-secondary"
            )}>
              {is5v5 ? <><Users className="mr-1.5 h-3.5 w-3.5" /> 5v5</> : <><Swords className="mr-1.5 h-3.5 w-3.5" /> 1v1</>}
            </span>
            {t.entryFee > 0 && (
              <span className="text-xs font-black text-white bg-destructive/80 border border-destructive px-2.5 py-1 rounded-lg uppercase shadow-sm">
                Взнос: {t.entryFee} ₽
              </span>
            )}
            <span className="text-xs font-semibold text-muted-foreground bg-secondary/5 px-2.5 py-1 rounded-lg border border-border/50">
              {t.status === 'open' ? 'Регистрация' : t.status === 'live' ? 'Идет турнир' : 'Завершен'}
            </span>
          </div>
          
          <h1 className="text-3xl font-display font-black leading-tight text-white uppercase sticker-text">
            {t.title}
          </h1>
          
          <div className="flex items-center gap-6 pt-2">
            <div className="space-y-1">
              <span className="text-[11px] font-bold text-muted-foreground uppercase">ПРИЗОВОЙ ФОНД</span>
              <div className="font-bold text-primary flex items-center gap-1.5 text-lg">
                <Trophy className="h-4 w-4 text-primary" /> {t.prizePool > 0 ? `${t.prizePool} ₽` : t.prize}
              </div>
            </div>
            <div className="space-y-1">
              <span className="text-[11px] font-bold text-muted-foreground uppercase">УЧАСТНИКИ</span>
              <div className="font-mono font-bold text-lg text-white">
                {t.entries.length} <span className="text-muted-foreground text-sm font-sans">/ {t.size}</span>
              </div>
            </div>
          </div>

          {championEntry && (
            <Card className="mt-6 p-4 rounded-3xl border-primary/30 bg-gradient-to-br from-primary/10 to-primary/5 shadow-md shadow-primary/10 flex items-center gap-4">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-yellow-400 to-yellow-600 text-yellow-950 shadow-inner shrink-0">
                <Medal className="h-8 w-8" />
              </div>
              <div>
                <p className="text-[10px] font-black text-primary uppercase tracking-widest">ЧЕМПИОН ТУРНИРА</p>
                <div className="flex items-center gap-2 mt-1">
                  {championEntry.avatar ? (
                    <img src={championEntry.avatar} alt="" className="h-6 w-6 rounded-lg object-cover" />
                  ) : (
                    <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-secondary text-[10px] font-bold">
                      {championEntry.name.charAt(0)}
                    </div>
                  )}
                  <span className="font-display font-black text-lg text-white flex items-center gap-1 uppercase">
                    {championEntry.name}
                    {championEntry.verified && (
                      <div className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-primary shrink-0 ml-1">
                        <svg className="h-2.5 w-2.5 text-primary-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={4}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                      </div>
                    )}
                  </span>
                </div>
              </div>
            </Card>
          )}

          {t.status === 'open' && (
            <div className="pt-4 mt-2">
              {t.joined ? (
                <div className="flex gap-2">
                  <div className="flex-1 bg-primary/10 text-primary font-black rounded-2xl py-3 px-4 flex items-center justify-center gap-2 border border-primary/20 uppercase">
                    <Crown className="h-5 w-5" /> ВЫ УЧАСТВУЕТЕ
                  </div>
                  <Button 
                    variant="outline"
                    onClick={handleLeave} 
                    disabled={leaveMutation.isPending} 
                    className="h-auto w-14 rounded-2xl text-destructive hover:bg-destructive/10 hover:text-destructive border-border/60 bg-card"
                  >
                    {leaveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-5 w-5" />}
                  </Button>
                </div>
              ) : confirmJoin ? (
                <div className="space-y-3">
                  <div className="bg-destructive/10 border border-destructive/30 rounded-2xl p-3 text-sm text-center font-medium">
                    <span className="block font-black text-destructive uppercase mb-1">Списание средств</span>
                    С баланса спишется <span className="font-bold text-white">{t.entryFee} ₽</span>.
                    <br />
                    <span className="text-[10px] text-muted-foreground uppercase mt-1 inline-block">Взнос возвращается при выходе до старта</span>
                  </div>
                  <div className="flex gap-2">
                    <Button 
                      variant="outline"
                      onClick={() => setConfirmJoin(false)} 
                      disabled={joinMutation.isPending}
                      className="flex-1 rounded-2xl font-bold h-12 uppercase"
                    >
                      ОТМЕНА
                    </Button>
                    <Button 
                      onClick={handleJoin} 
                      disabled={joinMutation.isPending}
                      className="flex-1 rounded-2xl font-black h-12 bg-primary text-primary-foreground hover:bg-primary/90 uppercase"
                    >
                      {joinMutation.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : "ПОДТВЕРДИТЬ"}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button 
                  size="lg"
                  onClick={handleJoin} 
                  disabled={joinMutation.isPending || t.entries.length >= t.size}
                  className="w-full rounded-2xl font-black text-base h-14 bg-primary text-primary-foreground hover:bg-primary/90 uppercase"
                >
                  {joinMutation.isPending ? <Loader2 className="h-5 w-5 animate-spin mr-2" /> : "УЧАСТВОВАТЬ"}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 px-4 py-6 max-w-2xl mx-auto w-full">
        {t.status === 'open' ? (
          <div className="space-y-4">
            <h2 className="text-lg font-display font-black uppercase text-white">СПИСОК УЧАСТНИКОВ</h2>
            <div className="grid gap-2">
              {t.entries.map((e, i) => (
                <Card key={e.id} className="flex items-center gap-3 p-3 rounded-2xl border-border shadow-sm bg-card">
                  <div className="text-xs font-mono font-bold text-muted-foreground w-6 text-center">{i + 1}</div>
                  {e.avatar ? (
                    <img src={e.avatar} alt="" className="h-10 w-10 rounded-xl object-cover bg-secondary/50" />
                  ) : (
                    <div className="h-10 w-10 rounded-xl bg-secondary flex items-center justify-center text-xs font-bold text-muted-foreground">
                      {e.name.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <div className="flex flex-col flex-1 min-w-0">
                    <div className="font-bold flex items-center gap-1.5 truncate text-sm uppercase text-white">
                      {e.name}
                      {e.verified && (
                        <div className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-primary shrink-0">
                          <svg className="h-2 w-2 text-primary-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={4}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                        </div>
                      )}
                    </div>
                  </div>
                  {e.id === t.myEntryId && (
                    <span className="text-[10px] font-black text-primary bg-primary/10 px-2 py-0.5 rounded-lg uppercase">ВЫ</span>
                  )}
                </Card>
              ))}
              {t.entries.length === 0 && (
                <Card className="text-center py-10 text-muted-foreground font-medium border-dashed border-border/60 rounded-3xl shadow-none">
                  Пока никого нет.<br/>Станьте первым участником!
                </Card>
              )}
            </div>
          </div>
        ) : (
          <TournamentBracket matches={t.matches} entries={t.entries} myEntryId={t.myEntryId} size={t.size} />
        )}
      </div>
    </div>
  );
}

function TournamentBracket({ matches, entries, myEntryId, size }: { matches: any[], entries: any[], myEntryId?: number | null, size: number }) {
  const rounds = Array.from(new Set(matches.map(m => m.round))).sort((a, b) => a - b);
  const totalRounds = Math.log2(size);
  
  const getEntry = (id: number | null | undefined) => entries.find(e => e.id === id);

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-display font-bold flex items-center gap-2">
          <Swords className="h-5 w-5 text-primary" /> Турнирная сетка
        </h2>
        <div className="text-[10px] text-muted-foreground flex items-center gap-1">
          <ShieldAlert className="h-3 w-3" /> Сетка формируется автоматически, результаты подтверждают судьи.
        </div>
      </div>
      
      {rounds.map(round => {
        const roundMatches = matches.filter(m => m.round === round).sort((a, b) => a.position - b.position);
        const isFinal = round === totalRounds;
        
        return (
          <div key={round} className="space-y-3">
            <h3 className={cn("text-sm font-bold uppercase text-muted-foreground", isFinal && "text-primary")}>
              {isFinal ? 'Финал' : `Раунд ${round}`}
            </h3>
            
            <div className="grid gap-3">
              {roundMatches.map(match => {
                const eA = getEntry(match.entryA);
                const eB = getEntry(match.entryB);
                const isMyMatch = match.entryA === myEntryId || match.entryB === myEntryId;
                const isReady = match.entryA && match.entryB && !match.winner;
                const isCompleted = !!match.winner;
                
                const card = (
                  <Card className={cn(
                    "flex flex-col border rounded-3xl overflow-hidden shadow-sm relative transition-all",
                    isReady ? "border-primary ring-1 ring-primary/30 bg-primary/5 cursor-pointer" : "border-border",
                    isCompleted && "opacity-80 grayscale-[20%]",
                    isMyMatch && !isCompleted ? "shadow-[0_0_15px_rgba(255,140,0,0.15)] shadow-md hover:scale-[1.02] border-primary" : "",
                    isFinal && "ring-2 ring-primary/20 bg-primary/5 border-primary/30",
                    "bg-card"
                  )}>
                    {isReady && !isCompleted && (
                      <div className="absolute right-3 top-1/2 -translate-y-1/2 z-10 flex items-center gap-1.5 bg-background/80 backdrop-blur-md px-2 py-0.5 rounded-full border border-primary/20 shadow-sm pointer-events-none">
                        <div className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
                        <span className="text-[9px] font-bold text-primary uppercase tracking-widest">Live</span>
                      </div>
                    )}
                    <MatchEntry entry={eA} winner={match.winner} isMine={eA?.id === myEntryId} />
                    <div className="h-px w-full bg-border/50 relative">
                      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-card border border-border/50 text-[9px] font-black text-muted-foreground px-1.5 py-0.5 rounded-md z-10 uppercase">
                        VS
                      </div>
                    </div>
                    <MatchEntry entry={eB} winner={match.winner} isMine={eB?.id === myEntryId} />
                  </Card>
                );
                
                return isMyMatch && !isCompleted ? (
                  <Link key={match.id} href={`/match/${match.id}`}>{card}</Link>
                ) : (
                  <div key={match.id}>{card}</div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function MatchEntry({ entry, winner, isMine }: { entry: any, winner?: number | null, isMine?: boolean }) {
  if (!entry) {
    return (
      <div className="flex items-center h-12 px-4 text-muted-foreground/50 text-sm font-medium bg-card">
        TBD
      </div>
    );
  }

  const isWinner = winner === entry.id;
  const isLoser = winner && winner !== entry.id;

  return (
    <div className={cn(
      "flex items-center gap-3 h-14 px-4 transition-colors relative bg-card",
      isWinner ? "bg-primary/5" : isLoser ? "opacity-60" : "",
    )}>
      {isMine && <div className="absolute left-0 top-3 bottom-3 w-1 rounded-r-full bg-primary" />}
      {entry.avatar ? (
        <img src={entry.avatar} alt="" className="h-8 w-8 rounded-xl object-cover bg-secondary/10 shrink-0" />
      ) : (
        <div className="h-8 w-8 shrink-0 rounded-xl bg-secondary/10 flex items-center justify-center text-[10px] font-bold text-muted-foreground">
          {entry.name.slice(0, 1).toUpperCase()}
        </div>
      )}
      <div className="flex-1 font-bold truncate flex items-center gap-1.5 text-sm">
        {entry.name}
        {entry.verified && (
          <div className="flex h-3 w-3 items-center justify-center rounded-full bg-primary shrink-0">
            <svg className="h-2 w-2 text-primary-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={4}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
          </div>
        )}
      </div>
      {isWinner && <Crown className="h-4 w-4 text-primary shrink-0" />}
    </div>
  );
}