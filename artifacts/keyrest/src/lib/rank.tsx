import * as React from "react"
import { cn } from "./utils"

export function getRank(rating: number) {
  if (rating < 1100) return { label: 'Бронза', colorClass: 'bg-[#cd7f32] text-white', borderClass: 'border-[#cd7f32]', gradientClass: 'from-[#cd7f32]/20 to-transparent' }
  if (rating < 1300) return { label: 'Серебро', colorClass: 'bg-[#c0c0c0] text-black', borderClass: 'border-[#c0c0c0]', gradientClass: 'from-[#c0c0c0]/20 to-transparent' }
  if (rating < 1600) return { label: 'Золото', colorClass: 'bg-[#ffd700] text-black', borderClass: 'border-[#ffd700]', gradientClass: 'from-[#ffd700]/20 to-transparent' }
  return { label: 'Легенда', colorClass: 'bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white', borderClass: 'border-fuchsia-500', gradientClass: 'from-violet-500/20 to-fuchsia-500/5' }
}

export function RankBadge({ rating, className }: { rating: number, className?: string }) {
  const rank = getRank(rating)
  return (
    <span className={cn("inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black uppercase shadow-sm", rank.colorClass, className)}>
      {rank.label}
    </span>
  )
}
