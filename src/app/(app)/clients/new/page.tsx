import { getSessionUser } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import ClientCreateForm from './ClientCreateForm'
import { ArrowLeft } from 'lucide-react'
import { ClientIcon } from '@/components/icons'
import { IS_DEV_BYPASS, MOCK_MEMBERS } from '@/lib/dev-mock'
import { MOCK_TRIALS } from '@/lib/dev-trials'
import { MOCK_CONFIG_OPTIONS } from '@/lib/dev-config'
import type { Profile, ConfigOption } from '@/lib/types'

export default async function NewClientPage({
  searchParams,
}: {
  searchParams: Promise<{ fromTrial?: string }>
}) {
  const { fromTrial } = await searchParams
  let userId = 'dev-user-1'
  let isAdmin = IS_DEV_BYPASS
  let members = MOCK_MEMBERS
  let configOptions: ConfigOption[] = []
  let prefill: { name: string; salesSpoc: string; country: string; companySize: string; modules: string[] } | null = null

  if (IS_DEV_BYPASS) {
    configOptions = MOCK_CONFIG_OPTIONS
    const trial = MOCK_TRIALS.find((account) => account.id === fromTrial)
    if (fromTrial && !trial) notFound()
    if (trial) prefill = { name: trial.name, salesSpoc: trial.sales_spoc ?? '', country: trial.country ?? '', companySize: trial.company_size ?? '', modules: trial.modules ?? [] }
  }

  if (!IS_DEV_BYPASS) {
    const { supabase, user } = await getSessionUser()
    if (!user) redirect('/login')
    userId = user.id

    const [{ data: profile, error: profileError }, { data: m, error: membersError }, { data: opts, error: optionsError }, trialRes] = await Promise.all([
      supabase.from('profiles').select('role').eq('id', user.id).single(),
      supabase.from('profiles').select('id, full_name, email, role').in('role', ['admin', 'member']).order('full_name'),
      supabase.from('config_options').select('*').order('sort_order'),
      fromTrial
        ? supabase.from('trial_accounts').select('name, sales_spoc, country, company_size, modules').eq('id', fromTrial).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ])

    if (profileError || membersError || optionsError || trialRes.error) throw new Error('Could not load the client form. Please try again.')
    if (fromTrial && !trialRes.data) notFound()

    if (profile?.role !== 'admin' && profile?.role !== 'member') redirect('/dashboard')
    isAdmin = profile.role === 'admin'

    members = (m ?? []) as Profile[]
    configOptions = (opts ?? []) as ConfigOption[]
    if (trialRes.data) {
      prefill = {
        name: trialRes.data.name ?? '',
        salesSpoc: trialRes.data.sales_spoc ?? '',
        country: trialRes.data.country ?? '',
        companySize: trialRes.data.company_size ?? '',
        modules: trialRes.data.modules ?? [],
      }
    }
  }

  return (
    <div className="tracker-page tracker-page--5xl p-4 sm:p-6 lg:p-8 w-full">
      <div className="mb-7">
        <Link href="/dashboard" className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mb-4">
          <ArrowLeft className="w-4 h-4" />
          Back to dashboard
        </Link>
        <h1 className="text-2xl font-semibold text-gray-900 flex items-center gap-2.5"><ClientIcon className="w-6 h-6 text-blue-600" />New client</h1>
        <p className="text-gray-500 mt-1 text-sm">
          After the client signs, copy the agreed COF scope into the implementation plan.
        </p>
      </div>

      {prefill && (
        <div className="mb-6 px-4 py-3 bg-purple-50 border border-purple-200 rounded-xl text-sm text-purple-800">
          Trial details have been copied into this form. Review them before creating the implementation.
        </div>
      )}

      <ClientCreateForm
        userId={userId}
        isAdmin={isAdmin}
        members={members}
        configOptions={configOptions}
        prefill={prefill}
        fromTrial={fromTrial}
        proposalUrl={process.env.NEXT_PUBLIC_PROPOSAL_APP_URL || 'https://sales.trytaqtics.com/'}
      />
    </div>
  )
}


