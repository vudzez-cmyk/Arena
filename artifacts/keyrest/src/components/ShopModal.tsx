import * as React from "react"
import { useGetArenaPass, useBuyArenaPass, useArenaBuyVerify, getGetArenaPassQueryKey, getGetMeQueryKey } from "@workspace/api-client-react"
import { useQueryClient } from "@tanstack/react-query"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { useToast } from "@/hooks/use-toast"
import { Loader2, Ticket, CheckCircle2, ShoppingCart, Crown } from "lucide-react"

export function ShopModal({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const queryClient = useQueryClient()
  const { toast } = useToast()
  
  const { data: pass } = useGetArenaPass({ query: { queryKey: getGetArenaPassQueryKey(), enabled: open } })
  const buyPass = useBuyArenaPass()
  const buyVerify = useArenaBuyVerify()

  const handleBuyPass = () => {
    buyPass.mutate(undefined, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetArenaPassQueryKey() })
        queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() })
        toast({ title: "Battle Pass приобретен!" })
      },
      onError: (err: any) => {
        toast({ title: "Ошибка", description: err.error || "Недостаточно средств", variant: "destructive" })
      }
    })
  }

  const handleBuyVerify = () => {
    buyVerify.mutate(undefined, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() })
        toast({ title: "Галочка приобретена!" })
      },
      onError: (err: any) => {
        toast({ title: "Ошибка", description: err.error || "Недостаточно средств", variant: "destructive" })
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md bg-card border-border rounded-3xl">
        <DialogHeader>
          <DialogTitle className="font-display font-black text-2xl uppercase flex items-center gap-2 text-white sticker-text">
            <ShoppingCart className="h-6 w-6 text-primary" />
            МАГАЗИН
          </DialogTitle>
        </DialogHeader>
        
        <div className="grid gap-4 mt-4">
          <div className="relative overflow-hidden rounded-2xl border border-primary/30 bg-primary/5 p-4 shadow-[0_0_15px_rgba(255,140,0,0.1)]">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/20 text-primary">
                  <Ticket className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="font-display font-black text-lg text-white uppercase">Battle Pass</h3>
                  <p className="text-sm font-medium text-muted-foreground">Элитные задачи и награды</p>
                </div>
              </div>
              <div className="text-right">
                <span className="block font-black text-primary">1000 ₽</span>
              </div>
            </div>
            <div className="mt-4">
              {pass?.premium ? (
                <div className="flex w-full items-center justify-center gap-2 rounded-xl bg-secondary py-2.5 text-sm font-black text-white uppercase">
                  <Crown className="h-4 w-4 text-primary" /> Активен
                </div>
              ) : (
                <Button 
                  className="w-full rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-black uppercase" 
                  onClick={handleBuyPass}
                  disabled={buyPass.isPending || !pass}
                >
                  {buyPass.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "КУПИТЬ"}
                </Button>
              )}
            </div>
          </div>

          <div className="relative overflow-hidden rounded-2xl border border-border p-4 bg-card shadow-sm">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-secondary text-primary">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="font-display font-black text-lg text-white uppercase">Галочка бойца</h3>
                  <p className="text-sm font-medium text-muted-foreground">Верификация в профиле</p>
                </div>
              </div>
              <div className="text-right">
                <span className="block font-black text-primary">500 ₽</span>
              </div>
            </div>
            <div className="mt-4">
              <Button 
                className="w-full rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-black uppercase" 
                onClick={handleBuyVerify}
                disabled={buyVerify.isPending}
              >
                {buyVerify.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "КУПИТЬ"}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
