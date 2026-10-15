import Select from '@/components/ui/Select'
import { getSessionUser } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, FilePlus2, Plus, Trash2, ExternalLink, Unlink } from 'lucide-react'
import { UseCasesIcon, ClientIcon } from '@/components/icons'
import type { UseCase } from '@/lib/types'
import { IS_DEV_BYPASS } from '@/lib/dev-mock'
import { createUseCaseAction, deleteUseCaseAction, addExampleAccountAction, removeExampleAccountAction } from './actions'
import { revalidatePath } from 'next/cache'
import LibraryForm from './LibraryForm'

const INDUSTRIES = [
  'Retail', 'Food & Beverage (QSR)', 'Hospitality', 'Healthcare',
  'Education', 'Financial Services', 'Manufacturing', 'E-commerce',
  'Technology', 'Real Estate', 'Logistics', 'Other',
]

async function deleteAction(formData: FormData) {
  'use server'
  const id = formData.get('id') as string
  await deleteUseCaseAction(id)
  revalidatePath('/library')
}

async function addExampleAction(formData: FormData) {
  'use server'
  const useCaseId = formData.get('use_case_id') as string
  const name = formData.get('name') as string
  const url = formData.get('url') as string
  const checklistTitle = formData.get('checklist_title') as string
  const formId = formData.get('form_id') as string
  await addExampleAccountAction(useCaseId, name, url, checklistTitle, formId)
}

async function removeExampleAction(formData: FormData) {
  'use server'
  const useCaseId = formData.get('use_case_id') as string
  const name = formData.get('name') as string
  await removeExampleAccountAction(useCaseId, name)
}

export default async function LibraryPage() {
  let useCases: UseCase[] = []
  let isAdmin = false

  if (IS_DEV_BYPASS) {
    isAdmin = true
    useCases = [
      {
        id: 'demo-uc-1',
        title: 'Daily Checklist Audits',
        description: 'Use Taqtics checklists for daily store opening/closing audits. Drives consistency across branches.',
        industry_tag: 'Retail',
        link: null,
        example_accounts: [],
        created_by: null,
        created_at: '2026-09-01T09:00:00Z',
      },
      {
        id: 'demo-uc-2',
        title: 'Kitchen Hygiene SOP Compliance',
        description: 'Run weekly kitchen hygiene SOPs via the platform. Send non-compliance alerts to area managers.',
        industry_tag: 'Food & Beverage (QSR)',
        link: null,
        example_accounts: [],
        created_by: null,
        created_at: '2026-09-01T09:00:00Z',
      },
    ]
  } else {
    const { supabase, user } = await getSessionUser()
    if (!user) redirect('/login')

    const { data: me, error: profileError } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (profileError) throw new Error('Could not load your access permissions. Try again.')
    isAdmin = me?.role === 'admin'
    if (!isAdmin) redirect('/dashboard')

    const { data: uc, error: libraryError } = await supabase
      .from('use_cases')
      .select('*')
      .order('industry_tag', { ascending: true })
      .order('title', { ascending: true })
    if (libraryError) throw new Error('Could not load the use case library. Try again.')
    useCases = (uc ?? []) as UseCase[]
  }

  const grouped = useCases.reduce<Record<string, UseCase[]>>((acc, uc) => {
    const key = uc.industry_tag ?? 'Other'
    ;(acc[key] ??= []).push(uc)
    return acc
  }, {})

  return (
    <div className="tracker-page tracker-page--3xl p-4 sm:p-6 lg:p-8 w-full" data-tour="library-list">
      <Link
        href="/dashboard"
        className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mb-6 w-fit"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        Dashboard
      </Link>

      <div className="flex items-start justify-between mb-8">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-blue-50 rounded-xl flex items-center justify-center">
            <UseCasesIcon className="w-5 h-5 text-blue-600" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-gray-900">Use case library</h1>
            <p className="text-gray-500 text-sm">{useCases.length} entries · matched to clients by industry</p>
          </div>
        </div>
      </div>

      {/* Add form */}
      {isAdmin && (
        <div className="bg-white border border-gray-200 rounded-xl p-5 mb-8">
          <h2 className="font-semibold text-gray-900 flex items-center gap-2 mb-4">
            <FilePlus2 className="w-4 h-4 text-blue-500" aria-hidden="true" />
            Add use case
          </h2>
          <LibraryForm action={createUseCaseAction} resetOnSuccess className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-gray-600 mb-1">Title *</label>
                <input
                  name="title"
                  aria-label="Use case title"
                  required
                  placeholder="e.g. Daily Checklist Audits"
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Industry tag</label>
                <Select
                  name="industry_tag"
                  aria-label="Industry"
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm bg-white text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">All industries</option>
                  {INDUSTRIES.map((ind) => <option key={ind} value={ind}>{ind}</option>)}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Link (optional)</label>
                <input
                  name="link"
                  aria-label="Reference URL"
                  type="url"
                  placeholder="https://…"
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-gray-600 mb-1">Description</label>
                <textarea
                  name="description"
                  aria-label="Use case description"
                  rows={2}
                  placeholder="Describe when to use this and the expected result."
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                />
              </div>
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-5 py-2 bg-blue-600 text-white rounded-xl text-sm font-semibold hover:bg-blue-700 transition-colors"
            >
              <FilePlus2 className="w-4 h-4" aria-hidden="true" />Add to library
            </button>
          </LibraryForm>
        </div>
      )}

      {/* Library grouped by industry */}
      {useCases.length === 0 ? (
        <div className="text-center py-16 text-gray-400">
          <UseCasesIcon className="w-10 h-10 mx-auto mb-3 opacity-30" aria-hidden="true" />
          <p className="text-sm">No use cases yet. Add one above.</p>
        </div>
      ) : (
        <div className="space-y-6">
          {Object.entries(grouped).map(([industry, items]) => (
            <div key={industry}>
              <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">{industry}</h3>
              <div className="bg-white border border-gray-200 rounded-xl divide-y divide-gray-100 overflow-hidden">
                {items.map((uc) => (
                  <div key={uc.id} className="px-5 py-4">
                    <div className="flex items-start gap-4">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="font-medium text-sm text-gray-900">{uc.title}</p>
                          {uc.link && (
                            <a
                              href={uc.link}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Open ${uc.title} reference in a new tab`}
                              title="Open use case reference"
                              className="text-blue-500 hover:text-blue-700"
                            >
                              <ExternalLink className="w-4 h-4" aria-hidden="true" />
                            </a>
                          )}
                        </div>
                        {uc.description && (
                          <p className="text-sm text-gray-500 mt-0.5 leading-snug">{uc.description}</p>
                        )}
                      </div>
                      {isAdmin && (
                        <LibraryForm action={deleteAction} confirmMessage={`Delete "${uc.title}" from the use case library?`}>
                          <input type="hidden" name="id" value={uc.id} />
                          <button
                            type="submit"
                            className="text-gray-300 hover:text-red-500 transition-colors"
                            title="Delete use case"
                            aria-label={`Delete ${uc.title}`}
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </LibraryForm>
                      )}
                    </div>

                    {/* Example accounts — real accounts to open when demoing this use case */}
                    {(uc.example_accounts && uc.example_accounts.length > 0) && (
                      <div className="flex items-center gap-1.5 flex-wrap mt-2">
                        {uc.example_accounts.map((acc) => (
                          <span
                            key={acc.name}
                            title={acc.checklistTitle ? `Search for: ${acc.checklistTitle}${acc.formId ? ` (${acc.formId})` : ''}` : undefined}
                            className="flex items-center gap-1.5 pl-2 pr-1 py-1 rounded-full bg-blue-50 border border-blue-200"
                          >
                            <a href={acc.url} target="_blank" rel="noopener noreferrer" className="text-[11px] font-medium text-blue-600 hover:text-blue-700 hover:underline">
                              {acc.name}
                            </a>
                            {acc.checklistTitle && (
                              <span className="text-[10px] text-blue-400 truncate max-w-[180px]">
                                · {acc.checklistTitle}{acc.formId ? ` (${acc.formId})` : ''}
                              </span>
                            )}
                            {isAdmin && (
                              <LibraryForm action={removeExampleAction}>
                                <input type="hidden" name="use_case_id" value={uc.id} />
                                <input type="hidden" name="name" value={acc.name} />
                                <button type="submit" title="Remove example account" aria-label={`Remove ${acc.name} from ${uc.title}`} className="text-blue-300 hover:text-red-500 flex-shrink-0">
                                  <Unlink className="w-4 h-4" aria-hidden="true" />
                                </button>
                              </LibraryForm>
                            )}
                          </span>
                        ))}
                      </div>
                    )}

                    {isAdmin && (
                      <details className="mt-2 group">
                        <summary className="text-xs text-gray-400 hover:text-gray-600 cursor-pointer list-none inline-flex items-center gap-1">
                          <ClientIcon className="w-4 h-4" aria-hidden="true" /> Add example account
                        </summary>
                        <LibraryForm action={addExampleAction} resetOnSuccess className="flex items-center gap-2 mt-2 flex-wrap">
                          <input type="hidden" name="use_case_id" value={uc.id} />
                          <input
                            name="name"
                  aria-label="Example account name"
                            required
                            placeholder="Account name"
                            className="px-2.5 py-1.5 border border-gray-200 rounded-lg text-xs text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-1 focus:ring-blue-500 w-32"
                          />
                          <input
                            name="url"
                  aria-label="Example account URL"
                            type="url"
                            required
                            placeholder="https://account.taqtics.co/"
                            className="px-2.5 py-1.5 border border-gray-200 rounded-lg text-xs text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-1 focus:ring-blue-500 flex-1 min-w-[160px]"
                          />
                          <input
                            name="checklist_title"
                  aria-label="Checklist title"
                            placeholder="Checklist title (optional)"
                            className="px-2.5 py-1.5 border border-gray-200 rounded-lg text-xs text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-1 focus:ring-blue-500 w-40"
                          />
                          <input
                            name="form_id"
                  aria-label="Form ID"
                            placeholder="Form ID (optional)"
                            className="px-2.5 py-1.5 border border-gray-200 rounded-lg text-xs text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-1 focus:ring-blue-500 w-28"
                          />
                          <button
                            type="submit"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-gray-900 text-white rounded-lg text-xs font-semibold hover:bg-gray-800 transition-colors"
                          >
                            <Plus className="w-4 h-4" aria-hidden="true" />Add
                          </button>
                        </LibraryForm>
                      </details>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
