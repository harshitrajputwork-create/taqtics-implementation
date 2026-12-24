'use client'

import { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import Link from 'next/link'
import { History, HeartPulse, HeartHandshake, KeyRound, ListChecks } from 'lucide-react'
import { TeamIcon, SettingsIcon, PlanIcon, UseCasesIcon } from '@/components/icons'
import TeamClient from '../team/TeamClient'
import ConfigEditor, { type TemplateStep } from '../config/ConfigEditor'
import ConfigOptionsEditor from '../config/ConfigOptionsEditor'
import type { Profile, Invitation, ConfigOption } from '@/lib/types'

type Tab = 'team' | 'config'

interface Props {
  initialTab: Tab
  members: Profile[]
  invitations: Invitation[]
  currentUserId: string | null
  steps: TemplateStep[]
  configOptions: ConfigOption[]
  optionsMigrationMissing: boolean
  stepsMigrationMissing: boolean
}

export default function SettingsView({
  initialTab, members, invitations, currentUserId, steps, configOptions, optionsMigrationMissing, stepsMigrationMissing,
}: Props) {
  const [tab, setTab] = useState<Tab>(initialTab)
  const router = useRouter()
  const pathname = usePathname()
  useEffect(() => { setTab(initialTab) }, [initialTab])
  function selectTab(next: Tab) { setTab(next); router.replace(`${pathname}?tab=${next}`, { scroll: false }) }

  return (
    <div>
      <div className="account-tabs flex gap-1 mb-8 border-b border-gray-200">
        <button
          onClick={() => selectTab('team')}
          aria-pressed={tab === 'team'}
          className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors -mb-px ${
            tab === 'team' ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <TeamIcon className="w-4 h-4" aria-hidden="true" /> Team
        </button>
        <button
          onClick={() => selectTab('config')}
          aria-pressed={tab === 'config'}
          className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors -mb-px ${
            tab === 'config' ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <SettingsIcon className="w-4 h-4" aria-hidden="true" /> Configuration
        </button>
        <Link href="/library" className="flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 border-transparent text-gray-500 hover:text-gray-700 transition-colors -mb-px">
          <UseCasesIcon className="w-4 h-4" aria-hidden="true" /> Use cases
        </Link>
        <Link href="/settings/audit" className="flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 border-transparent text-gray-500 hover:text-gray-700 transition-colors -mb-px">
          <History className="w-4 h-4" aria-hidden="true" /> Audit log
        </Link>
        <Link href="/settings/health" className="flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 border-transparent text-gray-500 hover:text-gray-700 transition-colors -mb-px">
          <HeartPulse className="w-4 h-4" aria-hidden="true" /> Health
        </Link>
        <Link href="/settings/csm" className="flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 border-transparent text-gray-500 hover:text-gray-700 transition-colors -mb-px">
          <HeartHandshake className="w-4 h-4" aria-hidden="true" /> CSM workspace
        </Link>
        <Link href="/settings/mcp" className="flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 border-transparent text-gray-500 hover:text-gray-700 transition-colors -mb-px">
          <KeyRound className="w-4 h-4" aria-hidden="true" /> Connect Claude
        </Link>
      </div>

      {tab === 'team' ? (
        <TeamClient members={members} invitations={invitations} currentUserId={currentUserId} />
      ) : (
        <div>
          <div className="mb-10">
            <div className="mb-5">
              <h2 className="text-base font-semibold text-gray-900 flex items-center gap-2"><ListChecks className="w-4 h-4 text-gray-500" aria-hidden="true" />Dropdown options</h2>
            </div>
            {optionsMigrationMissing && (
              <div className="mb-4 px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-800">
                Dropdown options could not be loaded. Refresh to try again.
              </div>
            )}
            <ConfigOptionsEditor initialOptions={configOptions} />
          </div>

          <hr className="border-gray-200 mb-10" />

          <div>
            <div className="mb-5">
              <h2 className="text-base font-semibold text-gray-900 flex items-center gap-2"><PlanIcon className="w-4 h-4 text-gray-500" aria-hidden="true" />Default 30-day plan</h2>
              <p className="text-sm text-gray-500 mt-1">
                New clients receive these steps. Changes apply to clients created after you save.
              </p>
            </div>
            {stepsMigrationMissing && (
              <div className="mb-4 px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-800">
                Couldn't load the saved plan. Showing defaults, read-only.
              </div>
            )}
            <ConfigEditor initialSteps={steps} readOnly={stepsMigrationMissing || steps.some(step => step.id.startsWith('local-'))} />
          </div>
        </div>
      )}
    </div>
  )
}
