import * as React from "react"
import { useGetGlobalChat, useSendGlobalMessage, getGetGlobalChatQueryKey } from "@workspace/api-client-react"
import { useQueryClient } from "@tanstack/react-query"
import { Link } from "wouter"
import { Loader2, MessageSquare, ImageIcon, Send, Pin, Smile, ChevronDown, ChevronUp } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useToast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { RankBadge } from "@/lib/rank"

const EMOJIS = ["👍","👎","🔥","😂","❤️","😍","🤡","💀","👀","🙏","💪","💯","🤬","😡","😎","😱","🤔","✅","❌","🚀","🎉","✨","🤯","🤮","🏆","👑","💸","💣","🔪"]

export default function Chat() {
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const bottomRef = React.useRef<HTMLDivElement>(null)
  const fileInputRef = React.useRef<HTMLInputElement>(null)

  const { data, isLoading } = useGetGlobalChat({
    query: { queryKey: getGetGlobalChatQueryKey(), refetchInterval: 4000 }
  })
  
  const sendMsg = useSendGlobalMessage()
  const [text, setText] = React.useState("")
  const [pinnedExpanded, setPinnedExpanded] = React.useState(false)

  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [data?.messages])

  if (isLoading && !data) {
    return (
      <div className="flex min-h-[80vh] items-center justify-center">
        <Loader2 className="h-10 w-10 animate-spin text-primary" />
      </div>
    )
  }

  const pinned = data?.pinned || []
  const messages = data?.messages || []

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    sendMsg.mutate({ data: { text } }, {
      onSuccess: () => {
        setText("")
        queryClient.invalidateQueries({ queryKey: getGetGlobalChatQueryKey() })
      },
      onError: (err: any) => {
        if (err.status === 429) {
          toast({ title: "Слишком часто", description: "Подождите немного перед отправкой следующего сообщения", variant: "destructive" })
        } else {
          toast({ title: "Ошибка", description: err.error || "Не удалось отправить сообщение", variant: "destructive" })
        }
      }
    })
  }

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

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

        sendMsg.mutate({ data: { image: dataUrl } }, {
          onSuccess: () => queryClient.invalidateQueries({ queryKey: getGetGlobalChatQueryKey() }),
          onError: (err: any) => {
            if (err.status === 429) {
              toast({ title: "Слишком часто", description: "Подождите немного", variant: "destructive" })
            } else {
              toast({ title: "Ошибка", description: err.error || "Не удалось отправить картинку", variant: "destructive" })
            }
          }
        })
      }
      img.src = event.target?.result as string
    }
    reader.readAsDataURL(file)
  }

  const parseTime = (dateStr: string) => {
    const d = new Date(dateStr)
    return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`
  }

  return (
    <div className="fixed inset-0 top-16 z-30 flex flex-col w-full max-w-2xl mx-auto bg-background md:border-x border-border/30 pb-[calc(4.5rem+env(safe-area-inset-bottom))]">
      <input type="file" accept="image/*" className="hidden" ref={fileInputRef} onChange={handleFileSelect} />
      
      <div className="shrink-0 flex items-center gap-2 px-4 py-3 bg-card/80 backdrop-blur-md border-b border-border/50 z-20">
        <MessageSquare className="h-5 w-5 text-primary" />
        <h1 className="font-display font-bold text-lg uppercase text-white">Чат</h1>
      </div>

      {pinned.length > 0 && (
        <div className="shrink-0 bg-primary/10 border-b border-primary/20 z-10">
          <div 
            className="flex items-center px-4 py-2 cursor-pointer transition-colors hover:bg-primary/20" 
            onClick={() => setPinnedExpanded(!pinnedExpanded)}
          >
            <Pin className="h-3.5 w-3.5 text-primary mr-2 shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider text-primary truncate">
                {pinned[0].text || "Картинка"}
              </p>
            </div>
            {pinned.length > 1 && (
              pinnedExpanded ? <ChevronUp className="h-4 w-4 text-primary" /> : <ChevronDown className="h-4 w-4 text-primary" />
            )}
          </div>
          
          {pinnedExpanded && pinned.length > 1 && (
            <div className="px-4 pb-2 space-y-2 border-t border-primary/10 pt-2">
              {pinned.slice(1).map(p => (
                <div key={p.id} className="bg-primary/5 rounded-xl p-2 text-xs text-white font-medium border border-primary/10 flex flex-col gap-1">
                  <div className="flex items-center gap-1 text-[9px] text-primary/80 font-black uppercase">
                    <span>{p.nickname}</span>
                    {p.admin && <span className="bg-destructive text-white px-1.5 py-0.5 rounded text-[8px]">АДМИН</span>}
                    <span className="ml-auto text-muted-foreground">{parseTime(p.createdAt)}</span>
                  </div>
                  {p.text && <p className="leading-snug">{p.text}</p>}
                  {p.image && <img src={p.image} alt="" className="mt-1 rounded-lg max-h-24 object-cover" />}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-2 py-4 space-y-2">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center space-y-3 opacity-60">
            <div className="h-12 w-12 rounded-full bg-secondary flex items-center justify-center">
              <MessageSquare className="h-6 w-6 text-muted-foreground" />
            </div>
            <p className="text-sm font-bold uppercase text-muted-foreground">Напишите первым!</p>
          </div>
        ) : (
          messages.map(m => {
            const isMine = m.mine
            const isAdmin = m.admin
            
            const profileLink = isAdmin || m.playerId === null ? "" : isMine ? "/profile" : `/player/${m.playerId}`
            const ProfileWrap = ({ className, children }: { className?: string; children: React.ReactNode }) =>
              profileLink ? (
                <Link href={profileLink} className={className}>{children}</Link>
              ) : (
                <div className={className}>{children}</div>
              )
            
            return (
              <div key={m.id} className={cn("flex max-w-[85%]", isMine ? "ml-auto flex-row-reverse" : "mr-auto")}>
                {!isMine && (
                  <ProfileWrap className="shrink-0 mt-auto mb-0.5 mx-1.5 cursor-pointer">
                    {m.avatar ? (
                      <img src={m.avatar} alt="" className="h-7 w-7 rounded-full object-cover" />
                    ) : (
                      <div className="h-7 w-7 rounded-full bg-secondary flex items-center justify-center text-[10px] font-bold text-muted-foreground">
                        {m.nickname[0]}
                      </div>
                    )}
                  </ProfileWrap>
                )}
                
                <div className={cn("flex flex-col", isMine ? "items-end" : "items-start")}>
                  {!isMine && (
                    <div className="flex items-center gap-1.5 mb-0.5 px-1 flex-wrap">
                      <ProfileWrap className="cursor-pointer">
                        <span className={cn("text-[10px] font-bold", isAdmin ? "text-destructive" : "text-white hover:text-primary transition-colors")}>
                          {isAdmin ? "Администратор" : m.nickname}
                        </span>
                      </ProfileWrap>
                      {m.verified && !isAdmin && (
                        <div className="flex h-2.5 w-2.5 items-center justify-center rounded-full bg-primary shrink-0">
                          <svg className="h-1.5 w-1.5 text-primary-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={4}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                        </div>
                      )}
                      {!isAdmin && <RankBadge rating={m.rating || 1000} className="scale-75 origin-left -ml-1 py-0 px-1" />}
                      <span className="text-[9px] text-muted-foreground/50 ml-1">{parseTime(m.createdAt)}</span>
                    </div>
                  )}

                  <div className={cn(
                    "rounded-2xl px-3 py-1.5 text-sm shadow-sm",
                    isAdmin ? "bg-destructive/20 border border-destructive/30 text-white" :
                    isMine ? "bg-primary text-primary-foreground font-medium rounded-br-sm" : "bg-secondary text-secondary-foreground border border-border/50 rounded-bl-sm"
                  )}>
                    {m.text && <p className="break-words leading-snug">{m.text}</p>}
                    {m.image && <img src={m.image} alt="" className="mt-1.5 rounded-xl max-w-full h-auto max-h-48 object-cover" />}
                    {isMine && (
                      <div className="text-[9px] text-primary-foreground/70 text-right mt-0.5 -mb-0.5 font-medium leading-none">
                        {parseTime(m.createdAt)}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          })
        )}
        <div ref={bottomRef} />
      </div>

      <div className="shrink-0 p-2 border-t border-border/50 bg-card/80 backdrop-blur-md">
        <form onSubmit={handleSend} className="flex items-center gap-1">
          <Button type="button" variant="ghost" size="icon" onClick={() => fileInputRef.current?.click()} disabled={sendMsg.isPending} className="h-10 w-10 rounded-full shrink-0 text-muted-foreground hover:text-primary hover:bg-primary/10">
            <ImageIcon className="h-5 w-5" />
          </Button>
          
          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" variant="ghost" size="icon" className="h-10 w-10 rounded-full shrink-0 text-muted-foreground hover:text-primary hover:bg-primary/10">
                <Smile className="h-5 w-5" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-64 p-2 rounded-2xl border-border bg-card shadow-xl" side="top" align="start">
              <div className="grid grid-cols-6 gap-1">
                {EMOJIS.map(emoji => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => setText(prev => prev + emoji)}
                    className="h-8 flex items-center justify-center hover:bg-secondary rounded-lg text-lg transition-colors"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </PopoverContent>
          </Popover>

          <Input 
            value={text} 
            onChange={e => setText(e.target.value)} 
            placeholder="Сообщение..." 
            className="h-10 rounded-full bg-secondary/50 border-transparent focus-visible:ring-primary px-4 font-medium"
          />
          <Button type="submit" disabled={!text.trim() || sendMsg.isPending} size="icon" className="h-10 w-10 shrink-0 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 ml-1 shadow-sm">
            {sendMsg.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4 mr-0.5 mt-0.5" />}
          </Button>
        </form>
      </div>
    </div>
  )
}
