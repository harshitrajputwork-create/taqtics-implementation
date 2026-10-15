'use client'

import { useEffect, useState } from 'react'
import DateInput from '@/components/ui/DateInput'
import { localDateInput } from '../[id]/plan-dates'

export default function KickoffDateInput({ className }: { className: string }) {
  const [date, setDate] = useState('')
  useEffect(() => { setDate(localDateInput()) }, [])
  return <DateInput id="client-kickoff_date" name="kickoff_date" value={date} onChange={(event) => setDate(event.target.value)} className={className} />
}
