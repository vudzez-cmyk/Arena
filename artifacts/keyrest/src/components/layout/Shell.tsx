import * as React from "react"
import { Link, useLocation } from "wouter"
import { Swords, MessageSquare, User, Trophy, Plus } from "lucide-react"
import { cn, formatGold } from "@/lib/utils"
import { useGetMe } from "@workspace/api-client-react"
import { ShopModal } from "@/components/ShopModal"

interface ShellProps {
  children: React.ReactNode
}

const navItems = [
  { href: "/", label: "Арена", icon: Swords },
  { href: "/top", label: "Топ", icon: Trophy },
  { href: "/chat", label: "Чат", icon: MessageSquare },
  { href: "/profile", label: "Профиль", icon: User },
]

export function Shell({ children }: ShellProps) {
  const [location] = useLocation()
  const { data: me } = useGetMe()
  const [shopOpen, setShopOpen] = React.useState(false)

  const isActive = (href: string) =>
    location === href || (href !== "/" && location.startsWith(href))

  return (
    <div className="flex min-h-[100dvh] flex-col bg-background">
      {/* Top brand bar */}
      <header className="sticky top-0 z-50 flex h-16 items-center justify-between border-b bg-background/80 px-4 backdrop-blur-md">
        <Link href="/" className="flex items-center">
          <span className="font-display text-xl font-black uppercase tracking-wider text-foreground">
            TOBDO <span className="text-primary">ARENA</span>
          </span>
        </Link>
        <button 
          onClick={() => setShopOpen(true)}
          className="group flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-1 py-1 pr-3 text-sm tabular-nums shadow-sm transition-all hover:bg-primary/20 active:scale-95 cursor-pointer"
        >
          <div className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground font-black">
            <Plus className="h-4 w-4" />
          </div>
          <span className="font-bold text-foreground pl-1">
            {me ? formatGold(me.goldBalance) : "—"}
          </span>
          <span className="font-black text-primary">₽</span>
        </button>
      </header>

      <ShopModal open={shopOpen} onOpenChange={setShopOpen} />

      {/* Main content — padded at the bottom for the fixed nav */}
      <main className="w-full max-w-full flex-1 overflow-x-hidden pb-24">
        {children}
      </main>

      {/* Bottom navigation bar */}
      <nav className="fixed bottom-0 left-0 right-0 z-50 border-t bg-card/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-stretch justify-around px-2 pb-[env(safe-area-inset-bottom)]">
          {navItems.map((item) => {
            const active = isActive(item.href)
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "group relative flex flex-1 flex-col items-center justify-center gap-1 py-3 text-[11px] font-semibold transition-colors",
                  active
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span
                  className={cn(
                    "flex h-9 w-16 items-center justify-center rounded-full transition-all duration-200",
                    active
                      ? "bg-primary/15 text-primary"
                      : "text-current group-hover:bg-secondary/10",
                  )}
                >
                  <item.icon className="h-5 w-5" />
                </span>
                <span className="leading-none">{item.label}</span>
              </Link>
            )
          })}
        </div>
      </nav>
    </div>
  )
}
