import { Fragment } from 'react'
import { parseFormatted } from '@/lib/rich-text'

const MENTION = /(@[A-Za-z][\w' -]*)/g

function withMentions(text: string, mentionClassName: string) {
  return text.split(MENTION).map((part, i) =>
    part.startsWith('@') ? <span key={i} className={`${mentionClassName} font-medium`}>{part}</span> : <Fragment key={i}>{part}</Fragment>,
  )
}

/** Shows a note or remark with its bold, italic and larger-text formatting and highlighted @mentions. */
export default function RichText({ text, className = '', mentionClassName = 'text-blue-600' }: {
  text: string
  className?: string
  mentionClassName?: string
}) {
  const lines = parseFormatted(text)
  return (
    <p className={`whitespace-pre-wrap break-words ${className}`}>
      {lines.map((line, i) => {
        const content = line.parts.map((part, j) => {
          const inner = withMentions(part.text, mentionClassName)
          if (part.bold) return <strong key={j} className="font-semibold text-gray-900">{part.italic ? <em>{inner}</em> : inner}</strong>
          if (part.italic) return <em key={j}>{inner}</em>
          return <Fragment key={j}>{inner}</Fragment>
        })
        return (
          <Fragment key={i}>
            {i > 0 && '\n'}
            {line.larger ? <span className="text-[1.2em] font-semibold leading-snug text-gray-900">{content}</span> : content}
          </Fragment>
        )
      })}
    </p>
  )
}
