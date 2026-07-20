import { useState, useRef } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { Link } from "wouter"
import {
  Coins,
  Copy,
  Check,
  Users,
  Gift,
  Ticket,
  Loader2,
  ShieldCheck,
  Edit2,
  Target,
  Upload,
  Crown,
  ShoppingCart,
  Image as ImageIcon,
  Star,
  Swords,
  Crosshair,
  Skull,
  Gamepad2,
  Activity,
  ThumbsDown,
  ChevronDown,
  ChevronUp
} from "lucide-react"
import {
  useGetMe,
  useRedeemPromo,
  useRedeemReferral,
  useGetMyTeam,
  useArenaChangeNickname,
  useArenaBuyVerify,
  useCreateTeam,
  useJoinTeam,
  useLeaveTeam,
  useArenaSetAvatar,
  useArenaSetStats,
  useGetArenaPass,
  useBuyArenaPass,
  useGetMyMatches,
  getGetMeQueryKey,
  getGetMyTeamQueryKey,
  getGetArenaPassQueryKey
} from "@workspace/api-client-react"
import { formatGold, cn, formatDate } from "@/lib/utils"
import { RankBadge } from "@/lib/rank"
import { useToast } from "@/hooks/use-toast"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { SupportSection } from "@/components/SupportSection"

async function compressImage(file: File, maxSize: number = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxSize) {
            height *= maxSize / width;
            width = maxSize;
          }
        } else {
          if (height > maxSize) {
            width *= maxSize / height;
            height = maxSize;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject('No canvas context');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.src = e.target?.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export default function Profile() {
  const qc = useQueryClient()
  const { data: me, isLoading } = useGetMe()
  const { data: myTeamData } = useGetMyTeam()
  const { data: passData } = useGetArenaPass()
  const { toast } = useToast()
  
  const { data: myMatchesData } = useGetMyMatches()
  
  const redeemPromo = useRedeemPromo()
  const changeNick = useArenaChangeNickname();
  const createTeam = useCreateTeam();
  const joinTeam = useJoinTeam();
  const leaveTeam = useLeaveTeam();
  const setAvatar = useArenaSetAvatar();
  const setStats = useArenaSetStats();

  const [promoInput, setPromoInput] = useState("")
  
  const [isEditingNick, setIsEditingNick] = useState(false);
  const [newNick, setNewNick] = useState("");
  const [isEditingFavGame, setIsEditingFavGame] = useState(false);
  const [newFavGame, setNewFavGame] = useState("");
  const [teamCode, setTeamCode] = useState("");
  const [newTeamName, setNewTeamName] = useState("");
  const [isCompressing, setIsCompressing] = useState(false);

  const submitPromo = () => {
    const code = promoInput.trim()
    if (!code) return
    redeemPromo.mutate(
      { data: { code } },
      {
        onSuccess: (result) => {
          qc.invalidateQueries({ queryKey: getGetMeQueryKey() })
          setPromoInput("")
          toast({ title: "Промокод применён!", description: result.message })
        },
        onError: (err: unknown) => {
          const msg =
            err && typeof err === "object" && "error" in err
              ? String((err as { error: unknown }).error)
              : "Проверьте код и попробуйте снова."
          toast({
            title: "Не удалось применить промокод",
            description: msg,
            variant: "destructive",
          })
        },
      },
    )
  }

  const handleChangeNick = () => {
    if (!newNick) return;
    changeNick.mutate({ data: { nickname: newNick } }, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getGetMeQueryKey() });
        setIsEditingNick(false);
        setNewNick("");
        toast({ title: "Никнейм изменен!" });
      },
      onError: (err: any) => {
        toast({ title: "Ошибка", description: err.error, variant: "destructive" });
      }
    });
  };

  const handleChangeFavGame = () => {
    if (!newFavGame) return;
    setStats.mutate({ data: { favoriteGame: newFavGame } }, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getGetMeQueryKey() });
        setIsEditingFavGame(false);
        setNewFavGame("");
        toast({ title: "Любимая игра обновлена!" });
      },
      onError: (err: any) => {
        toast({ title: "Ошибка", description: err.error, variant: "destructive" });
      }
    });
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsCompressing(true);
    try {
      const dataUrl = await compressImage(file, 256);
      setAvatar.mutate({ data: { avatar: dataUrl } }, {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getGetMeQueryKey() });
          toast({ title: "Аватар обновлен!" });
        },
        onError: (err: any) => {
          toast({ title: "Ошибка", description: err.error || "Не удалось загрузить аватар", variant: "destructive" });
        },
        onSettled: () => {
          setIsCompressing(false);
        }
      });
    } catch (err) {
      console.error(err);
      toast({ title: "Ошибка", description: "Не удалось обработать изображение", variant: "destructive" });
      setIsCompressing(false);
    }
  };

  const handleCreateTeam = () => {
    if (!newTeamName) return;
    createTeam.mutate({ data: { name: newTeamName } }, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getGetMyTeamQueryKey() });
        setNewTeamName("");
        toast({ title: "Команда создана!" });
      },
      onError: (err: any) => {
        toast({ title: "Ошибка", description: err.error, variant: "destructive" });
      }
    });
  };

  const handleJoinTeam = () => {
    if (!teamCode) return;
    joinTeam.mutate({ data: { code: teamCode } }, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getGetMyTeamQueryKey() });
        setTeamCode("");
        toast({ title: "Вы вступили в команду!" });
      },
      onError: (err: any) => {
        toast({ title: "Ошибка", description: err.error, variant: "destructive" });
      }
    });
  };

  const handleLeaveTeam = () => {
    leaveTeam.mutate(undefined, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getGetMyTeamQueryKey() });
        toast({ title: "Вы покинули команду" });
      },
      onError: (err: any) => {
        toast({ title: "Ошибка", description: err.error, variant: "destructive" });
      }
    });
  };

  if (isLoading || !me) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-6">
        <Skeleton className="h-28 w-full rounded-3xl" />
        <div className="mt-4 grid grid-cols-2 gap-3">
          {Array.from({ length: 2 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      </div>
    )
  }

  const team = myTeamData?.team;
  const pass = passData;

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-6 sm:py-8 space-y-8">
      {/* Identity */}
      <Card className="relative overflow-hidden flex flex-col items-center gap-4 rounded-3xl border-none p-6 shadow-xl bg-card">
        <div className="absolute inset-0 bg-gradient-to-br from-primary/10 to-transparent pointer-events-none" />
        
        <label className="relative block group cursor-pointer">
          <div className={cn(
            "relative h-24 w-24 overflow-hidden rounded-2xl ring-4 ring-card shadow-lg transition-transform group-hover:scale-105",
            isCompressing || setAvatar.isPending ? "opacity-50" : ""
          )}>
            {me.registered && me.avatar ? (
              <img src={me.avatar} alt="Avatar" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-primary text-4xl font-black text-primary-foreground">
                {me.username.charAt(0).toUpperCase()}
              </div>
            )}
            
            <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
              <ImageIcon className="h-8 w-8 text-white" />
            </div>
            
            {(isCompressing || setAvatar.isPending) && (
              <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-white" />
              </div>
            )}
          </div>
          {me.verified && (
            <div className="absolute -bottom-2 -right-2 flex h-8 w-8 items-center justify-center rounded-full bg-primary ring-4 ring-card shadow-sm z-10">
              <svg className="h-4 w-4 text-primary-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={4}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
            </div>
          )}
          <input type="file" accept="image/*" className="hidden" onChange={handleAvatarChange} disabled={isCompressing || setAvatar.isPending} />
        </label>
        
        <div className="text-center z-10">
          <h1 className="font-display text-2xl font-black sticker-text text-white uppercase">
            {me.registered ? me.gameNickname : `@${me.username}`}
          </h1>
          {me.registered && (
            <span className="mt-1 inline-block text-xs font-mono font-bold text-white/50 bg-white/5 px-2 py-0.5 rounded-md">ID: {me.gameId}</span>
          )}
        </div>
      </Card>

      {/* Stats Board */}
      {me.registered && (
        <section className="space-y-4">
          <h2 className="font-display text-xl font-black flex items-center gap-2 sticker-text text-white uppercase">
            <Activity className="h-5 w-5 text-primary" /> СТАТИСТИКА
          </h2>
          <Card className="rounded-3xl border-border bg-card p-4 shadow-sm">
            <div className="grid grid-cols-3 gap-3 mb-4">
              <div className="bg-secondary/40 p-3 rounded-2xl border border-border/50 text-center flex flex-col items-center justify-center">
                <span className="text-[10px] font-bold text-muted-foreground uppercase block mb-1">РЕЙТИНГ</span>
                <div className="font-display font-black text-xl text-primary flex items-center justify-center gap-1"><Star className="w-4 h-4" /> {me.rating || 1000}</div>
                <RankBadge rating={me.rating || 1000} className="mt-1" />
              </div>
              <div className="bg-secondary/40 p-3 rounded-2xl border border-border/50 text-center">
                <span className="text-[10px] font-bold text-muted-foreground uppercase block mb-1">WIN RATE</span>
                <span className="font-display font-black text-xl text-white">{(me.participations || 0) > 0 ? Math.round(((me.wins || 0) / (me.participations || 1)) * 100) : 0}%</span>
              </div>
              <div className="bg-secondary/40 p-3 rounded-2xl border border-border/50 text-center">
                <span className="text-[10px] font-bold text-muted-foreground uppercase block mb-1">K/D</span>
                <span className="font-display font-black text-xl text-white">{me.kd != null ? me.kd.toFixed(2) : "0.00"}</span>
              </div>
            </div>
            
            <div className="grid grid-cols-3 gap-y-3 gap-x-2 text-center text-sm font-medium border-t border-border/50 pt-4">
              <div>
                <span className="block text-[10px] font-bold text-muted-foreground uppercase mb-0.5">Убийства</span>
                <span className="text-white">{me.kills || 0}</span>
              </div>
              <div>
                <span className="block text-[10px] font-bold text-muted-foreground uppercase mb-0.5">Смерти</span>
                <span className="text-white">{me.deaths || 0}</span>
              </div>
              <div>
                <span className="block text-[10px] font-bold text-muted-foreground uppercase mb-0.5">Ассисты</span>
                <span className="text-white">{me.assists || 0}</span>
              </div>
              
              <div>
                <span className="block text-[10px] font-bold text-muted-foreground uppercase mb-0.5 mt-2 text-green-500">Победы</span>
                <span className="text-white">{me.wins || 0}</span>
              </div>
              <div>
                <span className="block text-[10px] font-bold text-muted-foreground uppercase mb-0.5 mt-2">Матчи</span>
                <span className="text-white">{(me.wins || 0) + (me.losses || 0)}</span>
              </div>
              <div>
                <span className="block text-[10px] font-bold text-muted-foreground uppercase mb-0.5 mt-2 text-red-500">Поражения</span>
                <span className="text-white">{me.losses || 0}</span>
              </div>
            </div>
          </Card>
        </section>
      )}

      {/* Match History */}
      {me.registered && myMatchesData && myMatchesData.matches.length > 0 && (
        <section className="space-y-4">
          <h2 className="font-display text-xl font-black flex items-center gap-2 sticker-text text-white uppercase">
            <Swords className="h-5 w-5 text-primary" /> ИСТОРИЯ МАТЧЕЙ
          </h2>
          <div className="grid gap-3">
            {myMatchesData.matches.slice(0, 5).map(m => (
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

      {/* Arena Settings */}
      {me.registered && (
        <section className="space-y-4">
          <h2 className="font-display text-xl font-black flex items-center gap-2 sticker-text text-white uppercase">
            НАСТРОЙКИ
          </h2>

          <div className="grid gap-3">
            <Card className="flex flex-col p-4 rounded-3xl border-border shadow-sm gap-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 flex items-center justify-center bg-secondary text-foreground rounded-xl border border-border/50">
                    <Edit2 className="h-5 w-5 opacity-70" />
                  </div>
                  <div>
                    <h3 className="font-bold text-sm uppercase">Сменить никнейм</h3>
                    <p className="text-xs text-muted-foreground">Обновить имя в профиле</p>
                  </div>
                </div>
                <Button 
                  variant="outline"
                  size="sm"
                  onClick={() => setIsEditingNick(!isEditingNick)}
                  className="rounded-xl font-bold border-border/60 hover:bg-secondary uppercase"
                >
                  {isEditingNick ? "ОТМЕНА" : "200 ₽"}
                </Button>
              </div>
              {isEditingNick && (
                <div className="flex gap-2 pt-2 border-t border-border/40">
                  <Input
                    type="text"
                    placeholder="Новый ник"
                    value={newNick}
                    onChange={e => setNewNick(e.target.value)}
                    className="rounded-xl font-mono text-sm bg-secondary/50 border-border/50 focus-visible:ring-primary"
                  />
                  <Button 
                    onClick={handleChangeNick}
                    disabled={changeNick.isPending || !newNick}
                    className="rounded-xl font-bold bg-primary hover:bg-primary/90 text-primary-foreground uppercase"
                  >
                    {changeNick.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "КУПИТЬ"}
                  </Button>
                </div>
              )}
            </Card>

            <Card className="flex flex-col p-4 rounded-3xl border-border shadow-sm gap-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 flex items-center justify-center bg-secondary text-foreground rounded-xl border border-border/50">
                    <Gamepad2 className="h-5 w-5 opacity-70" />
                  </div>
                  <div>
                    <h3 className="font-bold text-sm uppercase">Любимая игра</h3>
                    <p className="text-xs text-muted-foreground">{me.favoriteGame || "Не указана"}</p>
                  </div>
                </div>
                <Button 
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setIsEditingFavGame(!isEditingFavGame);
                    setNewFavGame(me.favoriteGame || "");
                  }}
                  className="rounded-xl font-bold border-border/60 hover:bg-secondary uppercase"
                >
                  {isEditingFavGame ? "ОТМЕНА" : "ИЗМЕНИТЬ"}
                </Button>
              </div>
              {isEditingFavGame && (
                <div className="flex gap-2 pt-2 border-t border-border/40">
                  <Input
                    type="text"
                    placeholder="Напр. Standoff 2"
                    value={newFavGame}
                    onChange={e => setNewFavGame(e.target.value)}
                    className="rounded-xl font-mono text-sm bg-secondary/50 border-border/50 focus-visible:ring-primary"
                  />
                  <Button 
                    onClick={handleChangeFavGame}
                    disabled={setStats.isPending || !newFavGame}
                    className="rounded-xl font-bold bg-primary hover:bg-primary/90 text-primary-foreground uppercase"
                  >
                    {setStats.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "СОХРАНИТЬ"}
                  </Button>
                </div>
              )}
            </Card>
          </div>
        </section>
      )}

      {/* Team 5v5 Section */}
      {me.registered && (
        <section className="space-y-4">
          <h2 className="font-display text-xl font-black flex items-center gap-2 sticker-text text-white uppercase">
            <Users className="h-5 w-5 text-primary" /> КОМАНДА 5V5
          </h2>
          
          {team ? (
            <Card className="p-4 rounded-3xl border-border shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xl font-display font-black uppercase text-primary">{team.name}</h3>
                </div>
                {team.isCaptain && (
                  <div className="bg-secondary px-3 py-1.5 rounded-xl text-xs font-mono font-bold flex items-center gap-2 select-all border border-border/50">
                    Код: <span className="text-white">{team.inviteCode}</span>
                  </div>
                )}
              </div>
              
              <div className="grid gap-2 bg-secondary/30 rounded-2xl p-2 border border-border/30">
                {team.members.map(m => (
                  <div key={m.id} className="flex items-center gap-3 bg-card p-2 rounded-xl shadow-sm border border-border">
                    <img src={m.avatar} alt="" className="h-8 w-8 rounded-lg object-cover bg-secondary" />
                    <div className="flex-1 font-bold text-sm flex items-center gap-1.5 uppercase">
                      {m.nickname}
                      {m.verified && <div className="h-2 w-2 rounded-full bg-primary" />}
                    </div>
                    {m.captain && <span className="text-[10px] font-black text-primary bg-primary/10 px-2 py-0.5 rounded-md uppercase">Капитан</span>}
                  </div>
                ))}
              </div>
              
              <Button 
                variant="destructive"
                className="w-full rounded-xl font-bold h-12 uppercase"
                onClick={handleLeaveTeam}
                disabled={leaveTeam.isPending}
              >
                {leaveTeam.isPending ? <Loader2 className="h-5 w-5 animate-spin mr-2" /> : null}
                Выйти из команды
              </Button>
            </Card>
          ) : (
            <div className="grid gap-3">
              <Card className="p-4 rounded-3xl border-border shadow-sm space-y-3">
                <h3 className="font-bold text-sm uppercase">Создать команду</h3>
                <div className="flex gap-2">
                  <Input
                    type="text"
                    placeholder="Название команды"
                    value={newTeamName}
                    onChange={e => setNewTeamName(e.target.value)}
                    className="rounded-xl font-bold uppercase bg-secondary/50 border-border/50 focus-visible:ring-primary"
                  />
                  <Button 
                    onClick={handleCreateTeam}
                    disabled={createTeam.isPending || !newTeamName}
                    className="rounded-xl font-bold bg-primary hover:bg-primary/90 text-primary-foreground uppercase"
                  >
                    {createTeam.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "СОЗДАТЬ"}
                  </Button>
                </div>
              </Card>
              
              <Card className="p-4 rounded-3xl border-border shadow-sm space-y-3">
                <h3 className="font-bold text-sm uppercase">Вступить по коду</h3>
                <div className="flex gap-2">
                  <Input
                    type="text"
                    placeholder="Код приглашения"
                    value={teamCode}
                    onChange={e => setTeamCode(e.target.value)}
                    className="rounded-xl font-mono bg-secondary/50 border-border/50 focus-visible:ring-primary"
                  />
                  <Button 
                    variant="outline"
                    onClick={handleJoinTeam}
                    disabled={joinTeam.isPending || !teamCode}
                    className="rounded-xl font-bold border-border hover:bg-secondary uppercase"
                  >
                    {joinTeam.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "ВОЙТИ"}
                  </Button>
                </div>
              </Card>
            </div>
          )}
        </section>
      )}

      {/* Enter a promo code */}
      <section className="space-y-4 pb-4">
        <h2 className="font-display text-xl font-black flex items-center gap-2 sticker-text text-white uppercase">
          <Gift className="h-5 w-5 text-primary" /> БОНУСЫ
        </h2>
        <Card className="rounded-3xl border-border p-4 shadow-sm bg-card">
          <h3 className="text-sm font-bold uppercase">Промокод</h3>
          <p className="mb-3 mt-1 text-xs text-muted-foreground font-medium">
            Введите промокод и получите бонусные рубли на счет.
          </p>
          <div className="flex gap-2">
            <Input
              placeholder="Напр. ARENA100"
              value={promoInput}
              onChange={(e) => setPromoInput(e.target.value)}
              className="font-mono rounded-xl bg-secondary/50 border-border/50 focus-visible:ring-primary"
            />
            <Button
              onClick={submitPromo}
              disabled={!promoInput.trim() || redeemPromo.isPending}
              className="shrink-0 rounded-xl font-bold bg-primary hover:bg-primary/90 text-primary-foreground uppercase"
            >
              {redeemPromo.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                "ПРИМЕНИТЬ"
              )}
            </Button>
          </div>
        </Card>
      </section>

      {/* Referral Section */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-black flex items-center gap-2 sticker-text text-white uppercase">
          ПРИГЛАСИ ДРУГА
        </h2>
        <Card className="p-4 space-y-3 border-primary/20 bg-card/60">
          <p className="text-sm text-muted-foreground">
            Зови друзей по своей ссылке и получай бонусы, когда они играют.
          </p>
          <div className="flex items-center gap-2">
            <div className="flex-1 truncate rounded-lg bg-secondary/40 px-3 py-2 text-xs font-mono">
              {`https://t.me/tobdobot?start=${me.referralCode}`}
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                void navigator.clipboard?.writeText(
                  `https://t.me/tobdobot?start=${me.referralCode}`,
                )
                toast({ title: "Ссылка скопирована!" })
              }}
            >
              Копировать
            </Button>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">
              Приглашено: <b className="text-white">{me.referralCount}</b>
            </span>
            <span className="text-muted-foreground">
              Заработано: <b className="text-primary">{Math.round(me.referralEarned * 100) / 100} ₽</b>
            </span>
          </div>
          <a
            href={`https://t.me/share/url?url=${encodeURIComponent(`https://t.me/tobdobot?start=${me.referralCode}`)}&text=${encodeURIComponent("Залетай в TOBDO ARENA — турниры по Standoff 2!")}`}
            target="_blank"
            rel="noreferrer"
            className="block"
          >
            <Button className="w-full font-display font-black uppercase">
              Поделиться в Telegram
            </Button>
          </a>
        </Card>
      </section>

      {/* Support Section */}
      {me.registered && (
        <section className="space-y-4 pb-4">
          <h2 className="font-display text-xl font-black flex items-center gap-2 sticker-text text-white uppercase">
            ПОДДЕРЖКА
          </h2>
          <SupportSection />
        </section>
      )}
    </div>
  )
}