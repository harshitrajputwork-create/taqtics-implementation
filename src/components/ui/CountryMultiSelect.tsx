'use client'

import { X } from 'lucide-react'
import Select from '@/components/ui/Select'
import { COUNTRIES, countryList, joinCountries } from '@/lib/countries'
import { cn } from '@/lib/utils'

/** Picks one or more countries; the value is the saved country text ("India, United Arab Emirates"). Chips sit under the dropdown so it lines up with fields beside it. */
export default function CountryMultiSelect({ value, onChange, className, 'aria-label': ariaLabel = 'Add a country', 'aria-labelledby': labelledBy }: {
  value: string
  onChange: (value: string) => void
  className?: string
  'aria-label'?: string
  'aria-labelledby'?: string
}) {
  const selected = countryList(value)
  const set = (list: string[]) => onChange(joinCountries(list) ?? '')
  return (
    <div className="space-y-1.5">
      <Select
        value=""
        aria-label={labelledBy ? undefined : ariaLabel}
        aria-labelledby={labelledBy}
        onChange={(event) => { if (event.target.value) set([...selected, event.target.value]) }}
        className={cn(className)}
      >
        <option value="">{selected.length ? 'Add another country' : 'Select countries'}</option>
        {COUNTRIES.filter(country => !selected.includes(country)).map((country) => <option key={country} value={country}>{country}</option>)}
      </Select>
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((country) => (
            <span key={country} className="inline-flex items-center gap-1 rounded-full bg-gray-100 py-0.5 pl-2.5 pr-1 text-xs text-gray-700">
              {country}
              <button type="button" aria-label={`Remove ${country}`} onClick={() => set(selected.filter(item => item !== country))} className="rounded-full p-0.5 lg:!min-h-0 text-gray-400 hover:bg-gray-200 hover:text-gray-700">
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
