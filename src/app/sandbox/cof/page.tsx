import Link from 'next/link'
import { ArrowRight, FolderOpen } from 'lucide-react'
import { getSandboxClients } from '@/lib/local-cof-sandbox'
import SandboxCreate from './SandboxCreate'

export const metadata = { title: 'COF walkthrough' }

export default async function SandboxStartPage() {
  const clients = await getSandboxClients()
  return <>
    <div><p className="text-xs font-medium uppercase tracking-wider text-blue-600">COF to implementation</p><h1 className="mt-2 text-2xl font-semibold text-gray-900">Create a client from the scope sheet</h1><p className="mt-2 max-w-3xl text-sm leading-relaxed text-gray-600">Upload the COF, review the extracted scope, then follow fee receipt, client submissions and the Go-Live Report.</p></div>
    <nav aria-label="Demo flow" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-600">{['COF scope', 'Simulated signing', 'Fee receipt', 'Dependencies & delivery', 'Go-Live Report'].map((label, index) => <span key={label} className="inline-flex items-center gap-3">{index > 0 && <ArrowRight className="h-4 w-4 text-gray-400" />}<span>{index + 1}. {label}</span></span>)}</nav>
    {clients.length > 0 && <section className="rounded-xl border border-gray-200 bg-white p-5"><h2 className="flex items-center gap-2 text-sm font-semibold text-gray-900"><FolderOpen className="h-4 w-4 text-gray-500" />Continue a saved demo</h2><div className="mt-3 space-y-2">{clients.map(item => <Link key={item.id} href={`/sandbox/cof/${item.id}`} className="flex min-h-11 flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-100 px-3 py-2 text-sm hover:bg-gray-50"><span className="font-medium text-gray-900">{item.name}</span><span className="inline-flex items-center gap-2 text-blue-700">{item.kickoff_date ? 'Implementation started' : 'Awaiting fee receipt'}<ArrowRight className="h-4 w-4" /></span></Link>)}</div></section>}
    <SandboxCreate />
  </>
}
