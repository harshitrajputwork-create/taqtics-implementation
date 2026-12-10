import { getSessionUser } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import ClientCreateForm from './ClientCreateForm'
import { ArrowLeft } from 'lucide-react'
import { ClientIcon } from '@/components/icons'
import type { Profile, ConfigOption } from '@/lib/types'

export const metadata = { title: 'New client' }

export default async function NewClientPage({
  searchParams,
}: {
  searchParams: Promise<{ fromTrial?: string }>
}) {
  const { fromTrial } = await searchParams
  let prefill: { name: string; salesSpoc: string; country: string; companySize: string; modules: string[]; industry: string; mrrUsd: number | null; ownerId: string | null } | null = null

  const { supabase, user } = await getSessionUser()
  if (!user) redirect('/login')
  const userId = user.id

  const [{ data: profile, error: profileError }, { data: m, error: membersError }, { data: opts, error: optionsError }, trialRes] = await Promise.all([
    supabase.from('profiles').select('role').eq('id', user.id).single(),
    supabase.from('profiles').select('id, full_name, email, role').in('role', ['admin', 'member']).order('full_name'),
    supabase.from('config_options').select('*').order('sort_order'),
    fromTrial
      ? supabase.from('trial_accounts').select('name, sales_spoc, country, company_size, modules, industry, mrr_usd, owner_id').eq('id', fromTrial).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ])

  if (profileError || membersError || optionsError || trialRes.error) throw new Error('Could not load the client form. Try again.')
  if (fromTrial && !trialRes.data) notFound()

  if (profile?.role !== 'admin' && profile?.role !== 'member') redirect('/dashboard')
  const isAdmin = profile.role === 'admin'

  const members = (m ?? []) as Profile[]
  const configOptions = (opts ?? []) as ConfigOption[]
  if (trialRes.data) {
    prefill = {
      name: trialRes.data.name ?? '',
      salesSpoc: trialRes.data.sales_spoc ?? '',
      country: trialRes.data.country ?? '',
      companySize: trialRes.data.company_size ?? '',
      modules: trialRes.data.modules ?? [],
      industry: trialRes.data.industry ?? '',
      mrrUsd: trialRes.data.mrr_usd ?? null,
      ownerId: trialRes.data.owner_id ?? null,
    }
  }

  return (
    <div className="tracker-page tracker-page--5xl p-4 sm:p-6 lg:p-8 w-full">
      <div className="mb-7">
        <Link href="/dashboard" className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mb-4">
          <ArrowLeft className="w-4 h-4" />
          Overview
        </Link>
        <h1 className="text-2xl font-semibold text-gray-900 flex items-center gap-2.5"><ClientIcon className="w-6 h-6 text-blue-600" />New client</h1>
      </div>

      {prefill && (
        <div className="mb-6 px-4 py-3 bg-purple-50 border border-purple-200 rounded-xl text-sm text-purple-800">
          Trial details are filled in. Check them before creating the client.
        </div>
      )}

      <ClientCreateForm
        userId={userId}
        isAdmin={isAdmin}
        members={members}
        configOptions={configOptions}
        prefill={prefill}
        fromTrial={fromTrial}
        proposalUrl={process.env.NEXT_PUBLIC_PROPOSAL_APP_URL || 'https://proposal.taqtics.in/'}
      />
    </div>
  )
}


