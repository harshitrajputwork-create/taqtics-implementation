'use client'

import { useEffect, useState } from 'react'
import { localDateInput } from '../[id]/plan-dates'

export default function KickoffDateInput({ className }: { className: string }) {
  const [date, setDate] = useState('')
  useEffect(() => { setDate(localDateInput()) }, [])
  return <input id="client-kickoff_date" name="kickoff_date" type="date" value={date} onChange={(event) => setDate(event.target.value)} className={className} />
}
