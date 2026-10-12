'use client'

import { useState, useTransition } from 'react'
import { actionErrorMessage } from '@/lib/action-error'

export function useClientMutation() {
  const [isPending, transition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  function start(action: () => Promise<void>) {
    setError(null)
    transition(async () => {
      try {
        await action()
      } catch (cause) {
        setError(actionErrorMessage(cause))
      }
    })
  }

  return { isPending, error, setError, start }
}
