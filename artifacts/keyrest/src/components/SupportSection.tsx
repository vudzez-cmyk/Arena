import * as React from "react"
import { useGetSupportTickets, useCreateSupportTicket, useGetSupportTicket, useSendSupportMessage, getGetSupportTicketsQueryKey, getGetSupportTicketQueryKey } from "@workspace/api-client-react"
import { useQueryClient } from "@tanstack/react-query"
import { Loader2, LifeBuoy, MessageSquare, Send, ArrowLeft, Plus } from "lucide-react"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { useToast } from "@/hooks/use-toast"

export function SupportSection() {
  const qc = useQueryClient()
  const { toast } = useToast()
  
  const { data, isLoading } = useGetSupportTickets()
  const createTicket = useCreateSupportTicket()
  
  const [view, setView] = React.useState<'list' | 'create' | 'ticket'>('list')
  const [activeId, setActiveId] = React.useState<number | null>(null)
  
  const [category, setCategory] = React.useState<string | null>(null)
  const [text, setText] = React.useState("")

  const tickets = data?.tickets || []
  const categories = data?.categories || []

  const handleCreate = () => {
    if (!category || !text.trim()) return
    createTicket.mutate({ data: { category, text } }, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getGetSupportTicketsQueryKey() })
        setText("")
        setCategory(null)
        setView('list')
        toast({ title: "Обращение создано" })
      },
      onError: (err: any) => toast({ title: "Ошибка", description: err.error, variant: "destructive" })
    })
  }

  if (isLoading) return <div className="p-8 text-center"><Loader2 className="h-6 w-6 animate-spin mx-auto text-primary" /></div>

  if (view === 'create') {
    return (
      <Card className="p-4 rounded-3xl border-border bg-card shadow-sm space-y-4">
        <div className="flex items-center gap-3 mb-2">
          <Button variant="ghost" size="icon" onClick={() => setView('list')} className="h-8 w-8 rounded-xl bg-secondary/50">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <h3 className="font-display font-black uppercase">Новое обращение</h3>
        </div>
        
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {categories.map(c => (
              <Button
                key={c}
                variant="outline"
                className={cn("h-10 rounded-xl text-xs font-bold border-border/50", category === c ? "bg-primary/20 text-primary border-primary/40 hover:bg-primary/30" : "hover:bg-secondary")}
                onClick={() => setCategory(c)}
              >
                {c}
              </Button>
            ))}
          </div>
          <Input 
            placeholder="Опишите проблему..."
            value={text}
            onChange={e => setText(e.target.value)}
            className="rounded-xl bg-secondary/50 border-border/50 font-medium"
          />
          <Button 
            className="w-full rounded-xl font-black bg-primary text-primary-foreground hover:bg-primary/90 uppercase"
            disabled={!category || !text.trim() || createTicket.isPending}
            onClick={handleCreate}
          >
            {createTicket.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "СОЗДАТЬ"}
          </Button>
        </div>
      </Card>
    )
  }

  if (view === 'ticket' && activeId) {
    return <TicketView ticketId={activeId} onBack={() => { setView('list'); setActiveId(null); }} />
  }

  return (
    <Card className="p-4 rounded-3xl border-border bg-card shadow-sm space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <LifeBuoy className="h-5 w-5 text-primary" />
          <h3 className="font-display font-black uppercase text-white">Мои обращения</h3>
        </div>
        <Button size="sm" onClick={() => setView('create')} className="h-8 rounded-xl font-black bg-primary/20 text-primary hover:bg-primary/30 uppercase text-xs">
          <Plus className="h-3 w-3 mr-1" /> Создать
        </Button>
      </div>

      <div className="space-y-2">
        {tickets.length === 0 ? (
          <p className="text-center text-muted-foreground text-sm py-4 font-medium">Нет активных обращений</p>
        ) : (
          tickets.map(t => (
            <div 
              key={t.id} 
              onClick={() => { setActiveId(t.id); setView('ticket'); }}
              className="flex items-center justify-between p-3 rounded-2xl bg-secondary/20 hover:bg-secondary/40 transition-colors cursor-pointer border border-border/50"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm text-white uppercase">{t.category}</span>
                  <span className={cn("text-[10px] font-black uppercase px-2 py-0.5 rounded-md", t.status === 'closed' ? "bg-secondary text-muted-foreground" : t.status === 'answered' ? "bg-green-500/20 text-green-500" : "bg-yellow-500/20 text-yellow-500")}>
                    {t.status === 'closed' ? 'Закрыто' : t.status === 'answered' ? 'Отвечено' : 'Открыто'}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{t.createdAt}</p>
              </div>
            </div>
          ))
        )}
      </div>
    </Card>
  )
}

function TicketView({ ticketId, onBack }: { ticketId: number, onBack: () => void }) {
  const { data, isLoading } = useGetSupportTicket(ticketId, { query: { queryKey: getGetSupportTicketQueryKey(ticketId), refetchInterval: 8000 } })
  const sendMsg = useSendSupportMessage()
  const qc = useQueryClient()
  const { toast } = useToast()
  
  const [text, setText] = React.useState("")
  const bottomRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [data?.messages])

  if (isLoading || !data) return <div className="p-8 text-center"><Loader2 className="h-6 w-6 animate-spin mx-auto text-primary" /></div>

  const ticket = data
  const messages = data.messages

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    sendMsg.mutate({ id: ticketId, data: { text } }, {
      onSuccess: () => {
        setText("")
        qc.invalidateQueries({ queryKey: getGetSupportTicketQueryKey(ticketId) })
        qc.invalidateQueries({ queryKey: getGetSupportTicketsQueryKey() })
      },
      onError: (err: any) => toast({ title: "Ошибка", description: err.error, variant: "destructive" })
    })
  }

  return (
    <Card className="flex flex-col rounded-3xl border-border bg-card overflow-hidden h-[400px]">
      <div className="flex items-center gap-3 p-3 border-b border-border/50 bg-secondary/20">
        <Button variant="ghost" size="icon" onClick={onBack} className="h-8 w-8 rounded-xl">
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h3 className="font-display font-black text-white uppercase leading-none">{ticket.category}</h3>
          <span className={cn("text-[10px] font-bold uppercase", ticket.status === 'closed' ? "text-muted-foreground" : ticket.status === 'answered' ? "text-green-500" : "text-yellow-500")}>
            {ticket.status === 'closed' ? 'Закрыто' : ticket.status === 'answered' ? 'Ожидает ваших действий' : 'Ожидает ответа'}
          </span>
        </div>
      </div>
      
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.map(m => (
          <div key={m.id} className={cn("flex flex-col max-w-[85%]", m.fromAdmin ? "mr-auto items-start" : "ml-auto items-end")}>
            <span className={cn("text-[10px] font-bold uppercase mb-1", m.fromAdmin ? "text-primary" : "text-muted-foreground")}>
              {m.fromAdmin ? "Поддержка" : "Вы"}
            </span>
            <div className={cn(
              "rounded-2xl px-3 py-2 text-sm",
              m.fromAdmin ? "bg-primary/20 text-white border border-primary/30" : "bg-secondary text-secondary-foreground"
            )}>
              <p className="break-words font-medium">{m.text}</p>
            </div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {ticket.status !== 'closed' && (
        <div className="p-3 border-t border-border/50 bg-background/50">
          <form onSubmit={handleSend} className="flex items-center gap-2">
            <Input 
              value={text} 
              onChange={e => setText(e.target.value)} 
              placeholder="Сообщение..." 
              className="h-10 rounded-xl bg-secondary/50 border-transparent focus-visible:ring-primary font-medium"
            />
            <Button type="submit" disabled={!text.trim() || sendMsg.isPending} size="icon" className="h-10 w-10 shrink-0 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90">
              {sendMsg.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </Button>
          </form>
        </div>
      )}
    </Card>
  )
}
