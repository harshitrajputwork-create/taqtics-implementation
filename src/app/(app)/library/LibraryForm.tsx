'use client'

import { actionErrorMessage } from '@/lib/action-error'

import { useState, useTransition, type FormEvent, type ReactNode } from 'react'

export default function LibraryForm({ action, children, className, confirmMessage, resetOnSuccess = false }: {
  action: (formData: FormData) => Promise<unknown>
  children: ReactNode
  className?: string
  confirmMessage?: string
  resetOnSuccess?: boolean
}) {
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || (confirmMessage && !window.confirm(confirmMessage))) return
    const form = event.currentTarget
    const data = new FormData(form)
    setError(null)
    start(async () => {
      try {
        await action(data)
        if (resetOnSuccess) form.reset()
      } catch (error) {
        setError(actionErrorMessage(error, 'Could not save this change. Try again.'))
      }
    })
  }

  return (
    <form onSubmit={submit} className={className} aria-busy={pending}>
      <fieldset disabled={pending} className="contents">{children}</fieldset>
      {pending && <p role="status" className="text-xs text-gray-500 basis-full">Saving…</p>}
      {error && <p role="alert" className="text-xs text-red-600 basis-full mt-2">{error}</p>}
    </form>
  )
}
