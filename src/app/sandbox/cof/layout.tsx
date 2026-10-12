import Link from 'next/link'
import { FlaskConical, Workflow } from 'lucide-react'
import { assertLocalCofSandbox } from '@/lib/local-cof-sandbox'

export const dynamic = 'force-dynamic'

export default async function SandboxLayout({ children }: { children: React.ReactNode }) {
  await assertLocalCofSandbox()
  return <>
    <a href="#sandbox-main" className="skip-link">Skip to workflow</a>
    <header className="border-b border-gray-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <Link href="/sandbox/cof" className="flex items-center gap-3 rounded-lg"><span className="grid h-10 w-10 place-items-center rounded-xl bg-blue-600 text-white"><Workflow className="h-5 w-5" /></span><span><span className="block font-semibold text-gray-900">Taqtics</span><span className="text-xs text-gray-500">Implementation workflow</span></span></Link>
        <span className="inline-flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800"><FlaskConical className="h-4 w-4" />Isolated local sandbox</span>
      </div>
    </header>
    <div className="border-b border-amber-200 bg-amber-50"><p className="mx-auto max-w-6xl px-4 py-3 text-sm text-amber-900 sm:px-6">The uploaded COF provides the scope. Signing, payment and delivery records in this sandbox are simulated and stay on this computer.</p></div>
    <main id="sandbox-main" className="tracker-page mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">{children}</main>
  </>
}
