import { useEffect, useRef, useState } from "react"

/**
 * Live-ticking Gold balance. Starts from `base` (the server-settled balance
 * captured at fetch time) and grows locally at `incomePerHour`. Re-syncs
 * whenever `base` or `incomePerHour` change (e.g. after a buy/withdraw refetch).
 */
export function useLiveGold(base: number, incomePerHour: number) {
  const [value, setValue] = useState(base)
  const baseRef = useRef(base)
  const sinceRef = useRef(Date.now())

  useEffect(() => {
    baseRef.current = base
    sinceRef.current = Date.now()
    setValue(base)
  }, [base, incomePerHour])

  useEffect(() => {
    if (incomePerHour <= 0) return
    const perSec = incomePerHour / 3600
    const timer = setInterval(() => {
      const elapsed = (Date.now() - sinceRef.current) / 1000
      setValue(baseRef.current + perSec * elapsed)
    }, 1000)
    return () => clearInterval(timer)
  }, [incomePerHour])

  return value
}
