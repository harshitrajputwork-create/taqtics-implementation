'use client'

import { forwardRef, useImperativeHandle, useRef, type KeyboardEvent, type RefObject, type TextareaHTMLAttributes } from 'react'
import { Bold, Italic, Heading } from 'lucide-react'
import { applyFormat, type TextFormat } from '@/lib/rich-text'

/** Applies a format to the textarea's selection and keeps the selection on the formatted text. */
export function formatTextarea(ref: RefObject<HTMLTextAreaElement | null>, value: string, onChange: (value: string) => void, format: TextFormat) {
  const el = ref.current
  if (!el) return
  const next = applyFormat(value, el.selectionStart ?? value.length, el.selectionEnd ?? value.length, format)
  onChange(next.value)
  requestAnimationFrame(() => { el.focus(); el.setSelectionRange(next.start, next.end) })
}

/** Ctrl/Cmd+B and Ctrl/Cmd+I. Returns true when the key was a formatting shortcut. */
export function handleFormatKey(e: KeyboardEvent<HTMLTextAreaElement>, ref: RefObject<HTMLTextAreaElement | null>, value: string, onChange: (value: string) => void) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return false
  const key = e.key.toLowerCase()
  if (key !== 'b' && key !== 'i') return false
  e.preventDefault()
  formatTextarea(ref, value, onChange, key === 'b' ? 'bold' : 'italic')
  return true
}

const BUTTONS: { format: TextFormat; label: string; Icon: typeof Bold }[] = [
  { format: 'bold', label: 'Bold (Ctrl+B)', Icon: Bold },
  { format: 'italic', label: 'Italic (Ctrl+I)', Icon: Italic },
  { format: 'larger', label: 'Larger text', Icon: Heading },
]

export default function FormatToolbar({ onFormat, disabled }: { onFormat: (format: TextFormat) => void; disabled?: boolean }) {
  return (
    <div role="toolbar" aria-label="Text formatting" className="flex items-center gap-0.5 mb-1">
      {BUTTONS.map(({ format, label, Icon }) => (
        <button
          key={format}
          type="button"
          title={label}
          aria-label={label}
          disabled={disabled}
          // Keeps the textarea's selection while the button is pressed.
          onPointerDown={e => e.preventDefault()}
          onClick={() => onFormat(format)}
          className="p-1 rounded text-gray-500 hover:text-gray-900 hover:bg-gray-100 disabled:opacity-40"
        >
          <Icon className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      ))}
    </div>
  )
}

type RichTextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> & {
  value: string
  onChange: (value: string) => void
}

/** A plain textarea with the formatting toolbar and shortcuts, for remarks and other single fields. */
export const RichTextarea = forwardRef<HTMLTextAreaElement, RichTextareaProps>(function RichTextarea({ value, onChange, onKeyDown, disabled, ...rest }, forwarded) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useImperativeHandle(forwarded, () => ref.current as HTMLTextAreaElement)
  return (
    <div>
      <FormatToolbar disabled={disabled} onFormat={format => formatTextarea(ref, value, onChange, format)} />
      <textarea
        {...rest}
        ref={ref}
        disabled={disabled}
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => { if (!handleFormatKey(e, ref, value, onChange)) onKeyDown?.(e) }}
      />
    </div>
  )
})
