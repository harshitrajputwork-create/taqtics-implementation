import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft, HeartPulse } from 'lucide-react'
import { getSessionUser } from '@/lib/supabase/server'
import CsmAccessForm from './CsmAccessForm'

export const metadata = { title: 'CSM workspace access' }

/** Admins choose who sees the CSM workspace. Implementation and free trials stay open to everyone. */
export default async function CsmAccessPage() {
  const { supabase, user } = await getSessionUser()
  if (!user) redirect('/login')
  const { data: me } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  if (me?.role !== 'admin') redirect('/dashboard')

  const [setting, picked, people] = await Promise.all([
    supabase.from('csm_settings').select('only_listed, updated_by_name, updated_at').eq('id', true).maybeSingle(),
    supabase.from('csm_members').select('user_id'),
    supabase.from('profiles').select('id, full_name, email, role').order('full_name'),
  ])
  const ready = !setting.error && !!setting.data && !picked.error

  return (
    <div className="tracker-page tracker-page--3xl p-4 sm:p-6 lg:p-8 w-full">
      <Link href="/settings" className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mb-6 w-fit">
        <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Settings
      </Link>
      <div className="flex items-center gap-3 mb-2">
        <div className="w-10 h-10 bg-indigo-50 rounded-xl flex items-center justify-center"><HeartPulse className="w-5 h-5 text-indigo-600" aria-hidden="true" /></div>
        <h1 className="text-2xl font-semibold text-gray-900">CSM workspace access</h1>
      </div>
      <p className="text-sm text-gray-600 mb-6">Choose who sees the Customer success workspace. Implementation and free trials stay open to everyone.</p>
      {!ready
        ? <div className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-800">This needs the CSM workspace SQL. Until it is run, the CSM workspace is hidden from everyone.</div>
        : <CsmAccessForm onlyListed={setting.data!.only_listed} picked={(picked.data ?? []).map(r => r.user_id)} me={user.id}
            people={(people.data ?? []).map(p => ({ id: p.id, name: p.full_name?.trim() || p.email, email: p.email, role: p.role }))}
            updated={setting.data!.updated_by_name ? { by: setting.data!.updated_by_name, at: setting.data!.updated_at } : null} />}
    </div>
  )
}
