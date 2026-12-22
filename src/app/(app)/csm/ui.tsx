'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { format, parseISO } from 'date-fns'
import { CURRENCIES, hasMoney, type Money } from '@/lib/csm-billing'
import type { CsmResult } from './types'

export const card = 'bg-white border border-gray-200 rounded-xl overflow-hidden'
export const head = 'csm-head flex flex-wrap items-baseline gap-2 px-4 py-3 border-b border-gray-100'
export const th = 'text-left text-[10px] font-semibold uppercase tracking-wider text-gray-500 px-3 py-2 whitespace-nowrap'
export const label = 'text-[11px] font-semibold uppercase tracking-wider text-gray-500'
export const input = 'w-full text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white'
export const chip = (on: boolean) => `px-2 py-0.5 text-[11px] rounded-md ${on ? 'bg-white shadow-sm text-gray-900 font-medium' : 'text-gray-600 hover:text-gray-900'}`
export const primaryButton = 'csm-primary px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-50'
export const secondaryButton = 'csm-secondary px-3.5 py-1.5 text-xs disabled:opacity-50'
export const day = (iso: string | null) => (iso ? format(parseISO(iso.slice(0, 10)), 'd MMM yyyy') : '—')
export const mon = (iso: string) => format(parseISO(iso.slice(0, 10)), 'MMM yy')
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`
export const money = (amount: number, currency: string) => `${currency} ${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
/** Amounts per currency, side by side: nothing is converted. */
export const amounts = (m: Money, none = '—') => (hasMoney(m) ? CURRENCIES.filter(c => m[c]).map(c => money(Math.round(m[c] as number), c)).join(' · ') : none)

export function Kpi({ value, label: text, detail, tone }: { value: string; label: string; detail?: string; tone?: 'red' | 'amber' }) {
  return (
    <div className="csm-kpi px-4 py-3">
      <p className={`csm-kpi-value text-2xl font-semibold ${tone === 'red' ? '!text-red-600' : tone === 'amber' ? '!text-amber-700' : ''}`}>{value}</p>
      <p className="text-[11px] text-gray-700">{text}</p>
      {detail && <p className="text-[10px] text-gray-500">{detail}</p>}
    </div>
  )
}

export function Field({ text, wide, children }: { text: string; wide?: boolean; children: React.ReactNode }) {
  return <label className={`text-[11px] text-gray-600 ${wide ? 'sm:col-span-2' : ''}`}>{text}<div className="mt-0.5">{children}</div></label>
}

export function useSave() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  function run(save: () => Promise<CsmResult>, after?: () => void) {
    setError(''); setSaved(false)
    start(async () => {
      const res = await save()
      if (res.error) { setError(res.error); return }
      setSaved(true); after?.(); router.refresh()
    })
  }
  return { pending, error, saved, run, setError }
}

export function SaveRow({ s, disabled, text, onCancel, localError }: { s: ReturnType<typeof useSave>; disabled: boolean; text: string; onCancel?: () => void; localError?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="submit" disabled={disabled || s.pending} className={primaryButton}>{s.pending ? 'Saving…' : text}</button>
      {onCancel && <button type="button" onClick={onCancel} className={secondaryButton}>Cancel</button>}
      {s.saved && !s.error && <span className="text-[11px] text-emerald-700">Saved</span>}
      {(localError || s.error) && <span role="alert" className="text-[11px] text-red-700">{localError || s.error}</span>}
    </div>
  )
}

export function Bars({ rows, empty, color = 'bg-red-500' }: { rows: { key: string; label: string; value: number; max: number; right: React.ReactNode }[]; empty: string; color?: string }) {
  if (!rows.length) return <p className="px-4 py-6 text-xs text-gray-400">{empty}</p>
  return (
    <div className="px-4 py-3 space-y-2">
      {rows.map(r => (
        <div key={r.key} className="grid grid-cols-[minmax(120px,40%)_1fr_auto] items-center gap-3 text-xs" title={`${r.label}: ${r.value}`}>
          <span className="text-gray-800 leading-snug">{r.label}</span>
          <span className="h-2 rounded-full bg-gray-100 overflow-hidden"><span className={`csm-bar block h-full rounded-full ${color}`} style={{ width: `${r.max ? Math.min(100, r.value / r.max * 100) : 0}%` }} /></span>
          <span className="text-right text-gray-600 whitespace-nowrap min-w-[64px]">{r.right}</span>
        </div>
      ))}
    </div>
  )
}
