import * as React from "react";
import { useGetArenaPass, useBuyArenaPass, useClaimPassTask, getGetArenaPassQueryKey, getGetMeQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Ticket, Check, Lock, Gift, Crown, Crosshair, Medal } from "lucide-react";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import passHero from "@/assets/pass-hero.jpg";

export default function Pass() {
  const { data: pass, isLoading } = useGetArenaPass({
    query: { queryKey: getGetArenaPassQueryKey() }
  });
  const queryClient = useQueryClient();
  const { toast } = useToast();
  
  const buyPass = useBuyArenaPass();
  const claimTask = useClaimPassTask();

  if (isLoading || !pass) {
    return (
      <div className="flex h-[80vh] items-center justify-center">
        <Loader2 className="h-10 w-10 animate-spin text-primary" />
      </div>
    );
  }

  const handleBuyPass = () => {
    buyPass.mutate(undefined, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetArenaPassQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
        toast({ title: "Пропуск приобретен!" });
      },
      onError: (err: any) => {
        toast({ title: "Ошибка", description: err.error || "Недостаточно средств", variant: "destructive" });
      }
    });
  };

  const handleClaim = (taskId: number) => {
    claimTask.mutate({ data: { taskId } }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetArenaPassQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
        toast({ title: "Награда получена!" });
      },
      onError: (err: any) => {
        toast({ title: "Ошибка", description: err.error, variant: "destructive" });
      }
    });
  };

  // Group tasks
  const freeTasks = pass.tasks.filter(t => !t.premium);
  const premiumTasks = pass.tasks.filter(t => t.premium);

  return (
    <div className="flex flex-col min-h-full pb-8">
      {/* Hero */}
      <div className="relative px-4 py-12 text-center flex flex-col items-center justify-center border-b bg-card shadow-sm overflow-hidden">
        <div className="absolute inset-0 bg-cover bg-center opacity-90" style={{ backgroundImage: `url(${passHero})` }} />
        <div className="absolute inset-0 bg-gradient-to-t from-card via-card/80 to-card/20" />
        <div className="absolute right-0 bottom-0 h-40 w-40 bg-accent/10 blur-3xl pointer-events-none rounded-full" />
        
        <div className={cn(
          "relative z-10 inline-flex h-20 w-20 items-center justify-center rounded-3xl mb-4 backdrop-blur-md",
          pass.premium ? "bg-accent/20 text-accent border-2 border-accent/50 shadow-[0_0_30px_rgba(255,170,0,0.4)]" : "bg-card/80 text-foreground border border-border/50"
        )}>
          {pass.premium ? <Crown className="h-10 w-10 drop-shadow-md" /> : <Ticket className="h-10 w-10" />}
        </div>
        
        <h1 className="relative z-10 text-3xl font-display font-black text-white drop-shadow-md uppercase sticker-text mt-4">
          BATTLE PASS
        </h1>
        <p className="relative z-10 text-sm font-medium text-white/80 mt-2 max-w-[280px]">
          Выполняйте боевые задачи и получайте рубли для турниров
        </p>

        {!pass.premium && (
          <Button 
            size="lg"
            onClick={handleBuyPass}
            disabled={buyPass.isPending}
            className="relative z-10 mt-6 font-black px-10 h-14 rounded-2xl shadow-xl shadow-primary/20 bg-primary text-primary-foreground hover:bg-primary/90 border-b-4 border-primary/50 transition-all active:border-b-0 active:translate-y-1 uppercase"
          >
            {buyPass.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <>КУПИТЬ ПРЕМИУМ ЗА {pass.price} ₽</>}
          </Button>
        )}
        {pass.premium && (
          <div className="relative z-10 mt-5 inline-flex items-center gap-1.5 px-4 py-2 bg-primary/20 border border-primary/30 text-primary rounded-full font-black text-xs shadow-sm uppercase">
            <Crown className="h-4 w-4" /> Премиум активен
          </div>
        )}
      </div>

      <div className="px-4 py-8 space-y-8 max-w-2xl mx-auto w-full">
        <TaskList title="Базовые задачи" icon={<Crosshair className="h-5 w-5" />} tasks={freeTasks} onClaim={handleClaim} isPending={claimTask.isPending} />
        
        <div className="relative">
          {!pass.premium && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-background/60 backdrop-blur-[2px] rounded-3xl border border-border/50">
              <div className="bg-card p-4 rounded-full shadow-sm mb-2 border border-border/40">
                <Lock className="h-6 w-6 text-accent" />
              </div>
              <p className="font-bold text-sm text-foreground">Требуется премиум пропуск</p>
            </div>
          )}
          <TaskList title="Элитные задачи" icon={<Medal className="h-5 w-5" />} tasks={premiumTasks} onClaim={handleClaim} isPending={claimTask.isPending} premium className={!pass.premium ? "opacity-40 pointer-events-none" : ""} />
        </div>
      </div>
    </div>
  );
}

function TaskList({ title, icon, tasks, onClaim, isPending, premium, className }: { title: string, icon?: React.ReactNode, tasks: any[], onClaim: (id: number) => void, isPending: boolean, premium?: boolean, className?: string }) {
  if (tasks.length === 0) return null;

  return (
    <div className={cn("space-y-4", className)}>
      <h2 className={cn("font-display text-lg font-black flex items-center gap-2 uppercase", premium ? "text-primary sticker-primary" : "text-foreground")}>
        {icon}
        {title}
      </h2>
      <div className="grid gap-3">
        {tasks.map(task => {
          const progressPct = Math.min(100, (task.progress / task.goal) * 100);
          const canClaim = task.progress >= task.goal && !task.claimed && !task.locked;
          
          return (
            <Card key={task.id} className={cn(
              "flex flex-col gap-3 p-4 rounded-3xl border-border transition-colors shadow-sm bg-card",
              task.claimed ? "opacity-60 grayscale-[30%]" : "",
              canClaim && "border-primary bg-primary/5 shadow-[0_0_15px_rgba(255,140,0,0.1)]"
            )}>
              <div className="flex justify-between items-start">
                <div className="space-y-1.5 pr-4">
                  <h3 className="font-bold text-sm leading-tight text-foreground uppercase">{task.title}</h3>
                  <div className="text-xs font-mono text-muted-foreground font-semibold">
                    {task.progress} / {task.goal}
                  </div>
                </div>
                <div className="shrink-0 font-bold text-primary text-sm bg-primary/10 px-2 py-1 rounded-lg">
                  +{task.rewardCoins} ₽
                </div>
              </div>
              
              <div className="flex items-center gap-4 mt-1">
                <div className="h-2 flex-1 bg-secondary rounded-full overflow-hidden">
                  <div 
                    className={cn("h-full transition-all duration-1000 rounded-full", task.claimed ? "bg-muted-foreground" : "bg-primary")} 
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                
                {canClaim ? (
                  <Button 
                    size="sm"
                    onClick={() => onClaim(task.id)}
                    disabled={isPending}
                    className="shrink-0 rounded-xl font-bold h-8 px-4 bg-primary hover:bg-primary/90 text-primary-foreground uppercase"
                  >
                    ЗАБРАТЬ
                  </Button>
                ) : (
                  <div className="shrink-0 h-8 w-8 flex items-center justify-center rounded-xl bg-secondary text-muted-foreground">
                    {task.claimed ? <Check className="h-4 w-4 text-foreground" /> : <Gift className="h-4 w-4" />}
                  </div>
                )}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}