import * as React from "react"
import { useParams } from "wouter"
import { useGetMatch, useGetMatchChat, useSendMatchMessage, useUploadMatchCheck, useUploadMatchResult, useCallMatchAdmin, useDisputeMatch, getGetMatchQueryKey, getGetMatchChatQueryKey } from "@workspace/api-client-react"
import { useQueryClient } from "@tanstack/react-query"
import { Loader2, AlertTriangle, MessageSquare, ImageIcon, ChevronLeft, Shield, Send, CheckCircle2, User, Swords, Camera, Trophy, Clock } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { useToast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"

function MatchTimer({ createdAt }: { createdAt: string }) {
  const [elapsed, setElapsed] = React.useState("")
  
  React.useEffect(() => {
    const start = new Date(createdAt).getTime()
    const update = () => {
      const now = Date.now()
      const diff = Math.floor((now - start) / 1000)
      if (diff < 0) return
      const h = Math.floor(diff / 3600)
      const m = Math.floor((diff % 3600) / 60)
      const s = diff % 60
      if (h > 0) {
        setElapsed(`${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`)
      } else {
        setElapsed(`${m}:${s.toString().padStart(2, '0')}`)
      }
    }
    update()
    const interval = setInterval(update, 1000)
    return () => clearInterval(interval)
  }, [createdAt])
  
  return <span className="font-mono tabular-nums">{elapsed}</span>
}

function DisputeBlock({ matchId }: { matchId: number }) {
  const [open, setOpen] = React.useState(false)
  const [text, setText] = React.useState("")
  const dispute = useDisputeMatch()
  const { toast } = useToast()

  const handleDispute = () => {
    dispute.mutate({ id: matchId, data: { text } }, {
      onSuccess: (res: any) => {
        toast({ title: `Спор отправлен админам${res.id ? `, обращение #${res.id}` : ''}` })
        setOpen(false)
      },
      onError: (err: any) => {
        toast({ title: "Ошибка", description: err.error || "Не удалось создать спор", variant: "destructive" })
      }
    })
  }

  if (!open) {
    return (
      <Button variant="outline" onClick={() => setOpen(true)} className="border-destructive/50 text-destructive hover:bg-destructive/10 uppercase font-bold text-xs h-9 rounded-xl mt-4">
        <AlertTriangle className="w-3.5 h-3.5 mr-1.5" /> Оспорить результат
      </Button>
    )
  }

  return (
    <div className="bg-background/50 backdrop-blur-sm rounded-2xl p-4 text-left space-y-3 border border-destructive/30 mt-4 mx-auto max-w-sm">
      <h3 className="text-xs font-black uppercase text-destructive flex items-center gap-1.5">
        <AlertTriangle className="w-3.5 h-3.5" /> Причина спора
      </h3>
      <Input 
        value={text} 
        onChange={e => setText(e.target.value)} 
        placeholder="Опишите проблему (необязательно)..." 
        className="h-10 rounded-xl text-sm bg-secondary/50 border-transparent focus-visible:ring-destructive font-medium"
      />
      <div className="flex justify-end gap-2 pt-1">
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)} className="h-9 rounded-xl text-xs font-bold">Отмена</Button>
        <Button size="sm" onClick={handleDispute} disabled={dispute.isPending} className="h-9 rounded-xl text-xs font-bold bg-destructive text-destructive-foreground hover:bg-destructive/90 uppercase">
          {dispute.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Отправить"}
        </Button>
      </div>
    </div>
  )
}

export default function Match() {
  const { id } = useParams()
  const matchId = Number(id)
  const { toast } = useToast()
  const queryClient = useQueryClient()
  
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const chatBottomRef = React.useRef<HTMLDivElement>(null)

  const { data: match, isLoading } = useGetMatch(matchId, { query: { queryKey: getGetMatchQueryKey(matchId), refetchInterval: 5000 } })
  const { data: chatData } = useGetMatchChat(matchId, { query: { queryKey: getGetMatchChatQueryKey(matchId), refetchInterval: 4000 } })

  const sendMsg = useSendMatchMessage()
  const uploadCheck = useUploadMatchCheck()
  const uploadResult = useUploadMatchResult()
  const callAdmin = useCallMatchAdmin()

  const [msg, setMsg] = React.useState("")
  const [uploadKind, setUploadKind] = React.useState<'ss' | 'ms' | 'chat' | 'result' | null>(null)

  // Scroll to bottom on new messages
  React.useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [chatData?.messages])

  if (isLoading || !match) {
    return (
      <div className="flex min-h-[80vh] items-center justify-center">
        <Loader2 className="h-10 w-10 animate-spin text-primary" />
      </div>
    )
  }

  const chatMessages = chatData?.messages || []
  const entryA = match.entryA
  const entryB = match.entryB

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !uploadKind) return

    const reader = new FileReader()
    reader.onload = (event) => {
      const img = new Image()
      img.onload = () => {
        const canvas = document.createElement("canvas")
        const ctx = canvas.getContext("2d")!
        const maxW = 1280
        const maxH = 1280
        let { width, height } = img

        if (width > height) {
          if (width > maxW) { height *= maxW / width; width = maxW; }
        } else {
          if (height > maxH) { width *= maxH / height; height = maxH; }
        }
        canvas.width = width; canvas.height = height
        ctx.drawImage(img, 0, 0, width, height)
        const dataUrl = canvas.toDataURL("image/jpeg", 0.8)

        if (uploadKind === 'chat') {
          sendMsg.mutate({ id: matchId, data: { image: dataUrl } }, {
            onSuccess: () => queryClient.invalidateQueries({ queryKey: getGetMatchChatQueryKey(matchId) })
          })
        } else if (uploadKind === 'result') {
          uploadResult.mutate({ id: matchId, data: { image: dataUrl } }, {
            onSuccess: (res: any) => {
              queryClient.invalidateQueries({ queryKey: getGetMatchQueryKey(matchId) })
              toast({ title: res.auto ? "Матч закрыт автоматически" : "Отправлено на проверку админам" })
            },
            onError: (err: any) => toast({ title: "Ошибка", description: err.error, variant: "destructive" })
          })
        } else {
          uploadCheck.mutate({ id: matchId, data: { kind: uploadKind, image: dataUrl } }, {
            onSuccess: () => {
              queryClient.invalidateQueries({ queryKey: getGetMatchQueryKey(matchId) })
              toast({ title: "Скриншот загружен" })
            },
            onError: (err: any) => toast({ title: "Ошибка", description: err.error, variant: "destructive" })
          })
        }
      }
      img.src = event.target?.result as string
    }
    reader.readAsDataURL(file)
  }

  const triggerUpload = (kind: 'ss' | 'ms' | 'chat' | 'result') => {
    setUploadKind(kind)
    fileInputRef.current?.click()
  }

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault()
    if (!msg.trim()) return
    sendMsg.mutate({ id: matchId, data: { text: msg } }, {
      onSuccess: () => {
        setMsg("")
        queryClient.invalidateQueries({ queryKey: getGetMatchChatQueryKey(matchId) })
      }
    })
  }

  const handleCallAdmin = () => {
    callAdmin.mutate({ id: matchId }, {
      onSuccess: () => toast({ title: "Администратор вызван" }),
      onError: (err: any) => toast({ title: "Ошибка", description: err.error, variant: "destructive" })
    })
  }

  const isUploading = uploadCheck.isPending || uploadResult.isPending
  const amIA = match.myEntry === match.entryA.id
  const mySideReady = amIA ? match.anticheat.sideAReady : match.anticheat.sideBReady
  const oppSideReady = amIA ? match.anticheat.sideBReady : match.anticheat.sideAReady
  
  const allReady = match.anticheat.ready

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-6 space-y-6 flex flex-col h-[100dvh]">
      <input type="file" accept="image/*" className="hidden" ref={fileInputRef} onChange={handleFileSelect} />
      
      {/* Header */}
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={() => window.history.back()} className="rounded-xl bg-card border border-border shrink-0">
          <ChevronLeft className="h-5 w-5" />
        </Button>
        <div className="flex-1">
          <h1 className="font-display font-black text-xl uppercase sticker-text text-white leading-none">{match.tournamentTitle}</h1>
          <div className="flex items-center flex-wrap gap-x-3 gap-y-1 mt-1">
            <span className="text-xs font-bold text-primary uppercase">Матч #{match.id} • Раунд {match.round}</span>
            <span className={cn(
              "text-[10px] font-black uppercase px-2 py-0.5 rounded-md",
              match.status === 'done' ? "bg-secondary text-muted-foreground" :
              allReady ? "bg-green-500/20 text-green-500" : "bg-yellow-500/20 text-yellow-500"
            )}>
              {match.status === 'done' ? "Завершён" : allReady ? "Можно играть" : "Ожидание античита"}
            </span>
            {match.status !== 'done' && match.createdAt && (
              <span className="flex items-center gap-1 text-[10px] font-bold text-muted-foreground bg-secondary/50 px-2 py-0.5 rounded-md">
                <Clock className="w-3 h-3" /> <MatchTimer createdAt={match.createdAt} />
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Versus Card */}
      <Card className="rounded-3xl border-border bg-card p-4 shadow-sm flex items-center justify-between">
        <div className="flex flex-col items-center gap-2 flex-1">
          <div className="relative">
            {entryA.avatar ? <img src={entryA.avatar} alt="" className="h-14 w-14 rounded-2xl object-cover" /> : <div className="h-14 w-14 rounded-2xl bg-secondary flex items-center justify-center font-black">{entryA.nickname[0]}</div>}
          </div>
          <span className="font-bold text-sm truncate max-w-[100px] uppercase text-white">{entryA.nickname}</span>
          <div className="flex gap-1">
            <div className={cn("h-2 w-2 rounded-full", match.anticheat.sideAReady ? "bg-green-500" : "bg-destructive")} title="Античит статус" />
          </div>
        </div>
        
        <div className="flex flex-col items-center justify-center px-4">
          <span className="font-display font-black text-2xl text-primary sticker-text">VS</span>
        </div>
        
        <div className="flex flex-col items-center gap-2 flex-1">
          <div className="relative">
            {entryB.avatar ? <img src={entryB.avatar} alt="" className="h-14 w-14 rounded-2xl object-cover" /> : <div className="h-14 w-14 rounded-2xl bg-secondary flex items-center justify-center font-black">{entryB.nickname[0]}</div>}
          </div>
          <span className="font-bold text-sm truncate max-w-[100px] uppercase text-white">{entryB.nickname}</span>
          <div className="flex gap-1">
            <div className={cn("h-2 w-2 rounded-full", match.anticheat.sideBReady ? "bg-green-500" : "bg-destructive")} title="Античит статус" />
          </div>
        </div>
      </Card>

      {match.status !== 'done' && (
        <>
          {/* Anticheat Panel */}
          <Card className="rounded-3xl border-primary/30 bg-primary/5 p-4 shadow-[0_0_15px_rgba(255,140,0,0.1)]">
            <div className="flex items-center gap-2 mb-4">
              <Shield className="h-5 w-5 text-primary" />
              <h2 className="font-display font-black uppercase text-white">Античит Проверка</h2>
            </div>
            
            {allReady ? (
              <div className="bg-green-500/10 border border-green-500/20 rounded-2xl p-4 text-center">
                <CheckCircle2 className="h-8 w-8 text-green-500 mx-auto mb-2" />
                <p className="font-black text-green-500 uppercase text-lg sticker-text">Матч можно начинать</p>
                <p className="text-sm font-medium text-green-400 mt-1">Оба игрока прошли проверку. Создавайте лобби и начинайте игру.</p>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground font-medium">Перед началом игры необходимо загрузить 2 скриншота:</p>
                <div className="grid grid-cols-1 gap-3">
                  <Button
                    variant={match.anticheat.mySsSent ? "secondary" : "default"}
                    className={cn("h-12 rounded-xl font-black uppercase", !match.anticheat.mySsSent && "bg-primary text-primary-foreground hover:bg-primary/90")}
                    onClick={() => triggerUpload('ss')}
                    disabled={isUploading}
                  >
                    {isUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : match.anticheat.mySsSent ? <><CheckCircle2 className="mr-2 h-5 w-5 text-green-500" /> SS ЗАГРУЖЕН</> : "SS — скриншот игры"}
                  </Button>
                  <Button
                    variant={match.anticheat.myMsSent ? "secondary" : "default"}
                    className={cn("h-12 rounded-xl font-black uppercase", !match.anticheat.myMsSent && "bg-primary text-primary-foreground hover:bg-primary/90")}
                    onClick={() => triggerUpload('ms')}
                    disabled={isUploading}
                  >
                    {isUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : match.anticheat.myMsSent ? <><CheckCircle2 className="mr-2 h-5 w-5 text-green-500" /> MS ЗАГРУЖЕН</> : "MS — процессы"}
                  </Button>
                </div>
              </div>
            )}
          </Card>

          {/* Result Submission */}
          {allReady && (
             <Button
               size="lg"
               className="w-full h-14 rounded-2xl bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white font-black uppercase text-base shadow-lg shadow-green-500/20"
               onClick={() => triggerUpload('result')}
               disabled={isUploading}
             >
               <Camera className="mr-2 h-5 w-5" /> ОТПРАВИТЬ ИТОГОВЫЙ СЧЁТ
             </Button>
          )}
        </>
      )}

      {match.status === 'done' && (
        <Card className="rounded-3xl border-primary bg-primary/10 p-6 text-center">
          <Trophy className="h-10 w-10 text-primary mx-auto mb-2" />
          <h2 className="font-display font-black text-2xl uppercase sticker-text text-white">МАТЧ ЗАВЕРШЕН</h2>
          <p className="text-muted-foreground font-bold mt-2">Победитель: {match.winnerEntry === entryA.id ? entryA.nickname : match.winnerEntry === entryB.id ? entryB.nickname : 'Неизвестно'}</p>
          <DisputeBlock matchId={matchId} />
        </Card>
      )}

      {/* Chat */}
      <Card className="flex-1 flex flex-col rounded-3xl border-border bg-card overflow-hidden min-h-[400px]">
        <div className="flex items-center justify-between p-3 border-b border-border/50 bg-secondary/20">
          <div className="flex items-center gap-2 font-display font-black uppercase text-white">
            <MessageSquare className="h-4 w-4 text-primary" /> Чат комнаты
          </div>
          <Button variant="outline" size="sm" onClick={handleCallAdmin} disabled={callAdmin.isPending} className="h-8 rounded-lg text-xs font-bold border-destructive/50 text-destructive hover:bg-destructive/10">
            <AlertTriangle className="h-3 w-3 mr-1" /> Позвать админа
          </Button>
        </div>
        
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {chatMessages.map(m => {
            const isMine = m.mine
            const isAdmin = m.admin
            
            return (
              <div key={m.id} className={cn("flex flex-col max-w-[85%]", isMine ? "ml-auto items-end" : "mr-auto items-start")}>
                <span className={cn("text-[10px] font-bold uppercase mb-1", isAdmin ? "text-destructive" : "text-muted-foreground")}>
                  {isAdmin ? "Администратор" : m.nickname}
                </span>
                <div className={cn(
                  "rounded-2xl px-3 py-2 text-sm",
                  isAdmin ? "bg-destructive/20 border border-destructive/30 text-white" :
                  isMine ? "bg-primary text-primary-foreground font-medium" : "bg-secondary text-secondary-foreground"
                )}>
                  {m.text && <p className="break-words">{m.text}</p>}
                  {m.image && <img src={m.image} alt="attached" className="mt-2 rounded-xl max-w-full h-auto max-h-48 object-cover" />}
                </div>
              </div>
            )
          })}
          <div ref={chatBottomRef} />
        </div>

        {match.status !== 'done' && (
          <div className="p-3 border-t border-border/50 bg-background/50">
            <form onSubmit={handleSendChat} className="flex items-center gap-2">
              <Button type="button" variant="ghost" size="icon" onClick={() => triggerUpload('chat')} disabled={sendMsg.isPending} className="rounded-xl shrink-0 text-muted-foreground hover:text-primary">
                <ImageIcon className="h-5 w-5" />
              </Button>
              <Input 
                value={msg} 
                onChange={e => setMsg(e.target.value)} 
                placeholder="Сообщение..." 
                className="h-10 rounded-xl bg-secondary/50 border-transparent focus-visible:ring-primary font-medium"
              />
              <Button type="submit" disabled={!msg.trim() || sendMsg.isPending} size="icon" className="h-10 w-10 shrink-0 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90">
                {sendMsg.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </Button>
            </form>
          </div>
        )}
      </Card>
    </div>
  )
}
