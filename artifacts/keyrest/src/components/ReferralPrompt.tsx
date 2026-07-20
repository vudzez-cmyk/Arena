import { useState } from "react"
import { Ticket, Loader2 } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { useQueryClient } from "@tanstack/react-query"
import { useGetMe, useRedeemReferral, getGetMeQueryKey } from "@/lib/api"
import { useToast } from "@/hooks/use-toast"

const STORAGE_KEY = "tobdo-ref-prompt-done"

export function ReferralPrompt() {
  const { data: me } = useGetMe()
  const qc = useQueryClient()
  const { toast } = useToast()
  const redeem = useRedeemReferral()
  const [code, setCode] = useState("")
  const [dismissed, setDismissed] = useState(
    () => localStorage.getItem(STORAGE_KEY) === "1",
  )

  // Ask only new players who haven't applied a code and haven't skipped yet.
  const open = !dismissed && !!me && !me.referredBy && me.minerCount === 0

  const close = () => {
    localStorage.setItem(STORAGE_KEY, "1")
    setDismissed(true)
  }

  const submit = () => {
    const value = code.trim()
    if (!value) return
    redeem.mutate(
      { data: { code: value } },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getGetMeQueryKey() })
          toast({
            title: "Код принят!",
            description: "Реферальный код успешно применён.",
          })
          close()
        },
        onError: () =>
          toast({
            title: "Не удалось применить код",
            description: "Проверьте код и попробуйте снова.",
            variant: "destructive",
          }),
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && close()}>
      <DialogContent className="max-w-sm rounded-3xl">
        <DialogHeader>
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10">
            <Ticket className="h-6 w-6 text-primary" />
          </div>
          <DialogTitle className="text-center">
            Есть реферальный код?
          </DialogTitle>
          <DialogDescription className="text-center">
            Если друг пригласил вас — введите его код. Позже это можно сделать
            в профиле.
          </DialogDescription>
        </DialogHeader>
        <Input
          placeholder="Напр. REST-XXXXX"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className="font-mono"
        />
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={close}
            className="flex-1 rounded-xl font-semibold"
          >
            Пропустить
          </Button>
          <Button
            onClick={submit}
            disabled={!code.trim() || redeem.isPending}
            className="flex-1 rounded-xl font-semibold"
          >
            {redeem.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              "Применить"
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
