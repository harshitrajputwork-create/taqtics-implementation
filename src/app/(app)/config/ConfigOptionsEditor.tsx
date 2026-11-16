'use client'

import { actionErrorMessage } from '@/lib/action-error'

import { useState, useTransition, useEffect } from 'react'
import { SquarePen, Save, X, Plus, Trash2, Blocks, UserRoundCheck, type LucideIcon } from 'lucide-react'
import { ContactsIcon } from '@/components/icons'
import {
  addConfigOptionAction,
  updateConfigOptionAction,
  deleteConfigOptionAction,
  setSalesSpocHubspotOwnerAction,
  listHubspotOwnersAction,
} from './actions'
import type { ConfigOption } from '@/lib/types'

const SECTION_LABELS: Record<string, string> = {
  sales_spoc: 'Sales SPOC',
  module: 'Modules',
  kam: 'Account manager',
}

const SECTION_ICONS: Record<string, LucideIcon> = {
  sales_spoc: ContactsIcon,
  module: Blocks,
  kam: UserRoundCheck,
}

type Owners = { id: string; name: string; email: string }[] | { error: string } | null

// Settings is admin-only, so this select is only ever shown to admins.
function HubspotUserSelect({ opt, owners }: { opt: ConfigOption; owners: Owners }) {
  const [value, setValue] = useState(opt.hubspot_owner_id ?? '')
  const [isPending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { setValue(opt.hubspot_owner_id ?? '') }, [opt.hubspot_owner_id])
  if (!owners) return null
  if ('error' in owners) return <span className="text-xs text-gray-400">{/not connected/i.test(owners.error) ? 'HubSpot is not connected' : owners.error}</span>
  function change(next: string) {
    const previous = value
    setValue(next); setError(null)
    start(async () => {
      const r = await setSalesSpocHubspotOwnerAction(opt.id, next || null)
      if (r.error) { setValue(previous); setError(r.error) }
    })
  }
  return (
    <>
      {error && <p role="alert" className="w-full text-xs text-red-600">{error}</p>}
      <select aria-label={`HubSpot user for ${opt.label}`} value={value} disabled={isPending} onChange={(e) => change(e.target.value)} className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white text-gray-700 max-w-[11rem]">
        <option value="">No HubSpot user</option>
        {value && !owners.some((o) => o.id === value) && <option value={value}>Unknown HubSpot user</option>}
        {owners.map((o) => <option key={o.id} value={o.id}>{o.name || o.email}</option>)}
      </select>
    </>
  )
}

function OptionRow({ opt, onDelete, owners }: { opt: ConfigOption; onDelete: () => void; owners: Owners }) {
  const [editing, setEditing] = useState(false)
  const [label, setLabel]     = useState(opt.label)
  const [isPending, start]    = useTransition()
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (!editing) setLabel(opt.label) }, [opt.label, editing])

  function save() {
    if (isPending || !label.trim()) return
    if (label.trim() === opt.label) { setEditing(false); return }
    setError(null)
    start(async () => {
      try { await updateConfigOptionAction(opt.id, label.trim()); setEditing(false) }
      catch (error) { setError(actionErrorMessage(error, 'Could not save the option.')) }
    })
  }

  function handleDelete() {
    if (!confirming) { setConfirming(true); return }
    setError(null)
    start(async () => {
      try { await deleteConfigOptionAction(opt.id); onDelete() }
      catch (error) { setError(actionErrorMessage(error, 'Could not delete the option.')) }
    })
  }

  if (editing) {
    return (
      <div className="flex items-center gap-2 py-2 flex-wrap">
        {error && <p role="alert" className="w-full text-xs text-red-600">{error}</p>}
        <input
          aria-label={`Edit ${opt.label}`}
          autoFocus
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') { setLabel(opt.label); setEditing(false) } }}
          className="flex-1 text-sm border border-blue-300 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500"
        />
        <button onClick={save} disabled={isPending || !label.trim()} aria-label={`Save ${opt.label}`} title="Save option" className="p-1.5 text-green-600 hover:bg-green-50 rounded-lg transition-colors">
          <Save className="w-4 h-4" aria-hidden="true" />
        </button>
        <button onClick={() => { setLabel(opt.label); setEditing(false) }} aria-label="Cancel editing option" title="Cancel" className="p-1.5 text-gray-400 hover:bg-gray-100 rounded-lg transition-colors">
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    )
  }

  return (
    <div className="flex items-center gap-2 py-2 group flex-wrap">
      {error && <p role="alert" className="w-full text-xs text-red-600">{error}</p>}
      <span className="flex-1 text-sm text-gray-700">{opt.label}</span>
      {opt.config_key === 'sales_spoc' && <HubspotUserSelect opt={opt} owners={owners} />}
      <button
        onClick={() => setEditing(true)}
        aria-label={`Edit ${opt.label}`}
        title="Edit option"
        className="opacity-100 md:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-all"
      >
        <SquarePen className="w-4 h-4" aria-hidden="true" />
      </button>
      <button
        onClick={handleDelete}
        disabled={isPending}
        className={`opacity-100 md:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 p-1.5 rounded-lg transition-all ${
          confirming
            ? 'opacity-100 text-red-600 hover:bg-red-50'
            : 'text-gray-400 hover:text-red-600 hover:bg-red-50'
        }`}
        title={confirming ? 'Click again to confirm' : 'Delete'}
        aria-label={`${confirming ? 'Confirm deletion of' : 'Delete'} ${opt.label}`}
      >
        <Trash2 className="w-4 h-4" aria-hidden="true" />
      </button>
      {confirming && (
        <button
          onClick={() => setConfirming(false)}
          aria-label="Cancel deleting option"
          title="Cancel"
          className="opacity-100 p-1.5 text-gray-400 hover:bg-gray-100 rounded-lg transition-all"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

function AddOption({ configKey }: { configKey: string }) {
  const [adding, setAdding]   = useState(false)
  const [label, setLabel]     = useState('')
  const [isPending, start]    = useTransition()
  const [error, setError] = useState<string | null>(null)

  function save() {
    if (!label.trim() || isPending) return
    setError(null)
    start(async () => {
      try { await addConfigOptionAction(configKey, label.trim()); setLabel(''); setAdding(false) }
      catch (error) { setError(actionErrorMessage(error, 'Could not add the option.')) }
    })
  }

  if (!adding) {
    return (
      <button
        onClick={() => setAdding(true)}
        className="flex items-center gap-1.5 text-xs text-blue-600 hover:text-blue-700 font-medium py-1.5 mt-1"
      >
        <Plus className="w-4 h-4" aria-hidden="true" /> Add option
      </button>
    )
  }

  return (
    <div className="flex items-center gap-2 py-2 mt-1 flex-wrap">
      {error && <p role="alert" className="w-full text-xs text-red-600">{error}</p>}
      <input
        aria-label={`New ${SECTION_LABELS[configKey]} option`}
        autoFocus
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') { setLabel(''); setAdding(false) } }}
        placeholder="New option…"
        className="flex-1 text-sm border border-blue-300 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500"
      />
      <button onClick={save} disabled={isPending || !label.trim()} aria-label="Save new option" title="Save option" className="p-1.5 text-green-600 hover:bg-green-50 rounded-lg disabled:opacity-40 transition-colors">
        <Save className="w-4 h-4" aria-hidden="true" />
      </button>
      <button onClick={() => { setLabel(''); setAdding(false) }} aria-label="Cancel adding option" title="Cancel" className="p-1.5 text-gray-400 hover:bg-gray-100 rounded-lg transition-colors">
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  )
}

interface Props {
  initialOptions: ConfigOption[]
}

export default function ConfigOptionsEditor({ initialOptions }: Props) {
  const [options, setOptions] = useState(initialOptions)
  useEffect(() => { setOptions(initialOptions) }, [initialOptions])
  const [owners, setOwners] = useState<Owners>(null)
  useEffect(() => {
    let live = true
    listHubspotOwnersAction().then((r) => { if (live) setOwners(r) }, () => { if (live) setOwners({ error: 'Could not load HubSpot users.' }) })
    return () => { live = false }
  }, [])

  const groups = Object.keys(SECTION_LABELS).map((key) => ({
    key,
    label: SECTION_LABELS[key],
    Icon: SECTION_ICONS[key],
    opts: options.filter((o) => o.config_key === key),
  }))

  return (
    <div className="space-y-6">
      {groups.map((group) => (
        <div key={group.key}>
          <h3 className="text-sm font-semibold text-gray-800 mb-2 flex items-center gap-2"><group.Icon className="w-4 h-4 text-gray-500" aria-hidden="true" />{group.label}</h3>
          <div className="bg-gray-50 border border-gray-200 rounded-xl px-4 divide-y divide-gray-100">
            {group.opts.length === 0 && (
              <p className="text-xs text-gray-400 py-3">No options yet.</p>
            )}
            {group.opts.map((opt) => (
              <OptionRow
                key={opt.id}
                opt={opt}
                owners={owners}
                onDelete={() => setOptions((prev) => prev.filter((o) => o.id !== opt.id))}
              />
            ))}
            <div className="py-1">
              <AddOption configKey={group.key} />
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}
