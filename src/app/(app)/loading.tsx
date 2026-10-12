import { Loader2 } from 'lucide-react'

export default function Loading() {
  return <div role="status" className="flex items-center gap-3 p-8 text-sm text-slate-500"><Loader2 aria-hidden="true" className="w-5 h-5 animate-spin" />Loading workspace…</div>
}
