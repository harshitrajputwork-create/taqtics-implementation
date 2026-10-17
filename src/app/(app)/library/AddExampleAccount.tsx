'use client'

import { useState } from 'react'
import { Plus } from 'lucide-react'
import { ClientIcon } from '@/components/icons'
import LibraryForm from './LibraryForm'

const field = 'px-2.5 py-1.5 border border-gray-200 rounded-lg text-xs text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-1 focus:ring-blue-500'

// Every use case used to build this form up front (hundreds of hidden inputs on one page);
// it is now built the first time its row is opened.
export default function AddExampleAccount({ useCaseId, action }: { useCaseId: string; action: (formData: FormData) => Promise<unknown> }) {
  const [opened, setOpened] = useState(false)
  return (
    <details className="mt-2 group" onToggle={(event) => { if (event.currentTarget.open) setOpened(true) }}>
      <summary className="text-xs text-gray-400 hover:text-gray-600 cursor-pointer list-none inline-flex items-center gap-1">
        <ClientIcon className="w-4 h-4" aria-hidden="true" /> Add example account
      </summary>
      {opened && (
        <LibraryForm action={action} resetOnSuccess className="flex items-center gap-2 mt-2 flex-wrap">
          <input type="hidden" name="use_case_id" value={useCaseId} />
          <input name="name" aria-label="Example account name" required placeholder="Account name" className={`${field} w-32`} />
          <input name="url" aria-label="Example account URL" type="url" required placeholder="https://account.taqtics.co/" className={`${field} flex-1 min-w-[160px]`} />
          <input name="checklist_title" aria-label="Checklist title" placeholder="Checklist title (optional)" className={`${field} w-40`} />
          <input name="form_id" aria-label="Form ID" placeholder="Form ID (optional)" className={`${field} w-28`} />
          <button type="submit" className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-gray-900 text-white rounded-lg text-xs font-semibold hover:bg-gray-800 transition-colors">
            <Plus className="w-4 h-4" aria-hidden="true" />Add
          </button>
        </LibraryForm>
      )}
    </details>
  )
}
