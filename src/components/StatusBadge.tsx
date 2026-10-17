import { cn, formatOverdue } from '@/lib/utils'
import type { ClientStatus } from '@/lib/types'
import type { LucideIcon } from 'lucide-react'
import { CompleteIcon, RiskIcon, BlockedIcon, HandoverIcon } from './icons'

const statusConfig: Record<ClientStatus, { label: string; classes: string; icon: LucideIcon }> = {
  on_track: {
    icon: CompleteIcon,
    label: 'On track',
    classes: 'bg-green-50 text-green-700 border-transparent',
  },
  at_risk: {
    icon: RiskIcon,
    label: 'At risk',
    classes: 'bg-amber-50 text-amber-700 border-transparent',
  },
  blocked_on_client: {
    icon: BlockedIcon,
    label: 'Blocked',
    classes: 'bg-red-50 text-red-700 border-transparent',
  },
  handed_over: {
    icon: HandoverIcon,
    label: 'Handed over',
    classes: 'bg-violet-50 text-violet-700 border-transparent',
  },
}

export default function StatusBadge({
  status,
  size = 'md',
  overdueDays,
}: {
  status: ClientStatus
  size?: 'sm' | 'md'
  overdueDays?: number
}) {
  const cfg = statusConfig[status]
  const Icon = cfg.icon
  const showOverdue =
    overdueDays != null && overdueDays > 0 && (status === 'at_risk' || status === 'blocked_on_client')
  return (
    <span
      title={status === 'blocked_on_client' ? 'Blocked on client' : cfg.label}
      className={cn(
        'inline-flex items-center gap-1 rounded-full border font-medium whitespace-nowrap',
        cfg.classes,
        size === 'sm' ? 'px-2 py-0.5 text-xs' : 'h-7 px-2.5 text-xs'
      )}
    >
      <Icon aria-hidden="true" className={size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5 flex-shrink-0'} />
      {cfg.label}
      {showOverdue && (
        <span className="opacity-70 font-semibold">· {formatOverdue(overdueDays)}</span>
      )}
    </span>
  )
}
