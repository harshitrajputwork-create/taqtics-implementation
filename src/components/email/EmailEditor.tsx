'use client'

import { useRef, useState, type ReactNode } from 'react'
import { EditorContent, Node, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Color, TextStyle } from '@tiptap/extension-text-style'
import Highlight from '@tiptap/extension-highlight'
import TextAlign from '@tiptap/extension-text-align'
import Image from '@tiptap/extension-image'
import {
  AlignCenter, AlignLeft, AlignRight, Bold, Highlighter, ImagePlus, Italic, Link2, List, ListOrdered,
  Minus, Quote, RemoveFormatting, Strikethrough, Underline as UnderlineIcon,
} from 'lucide-react'
import Select from '@/components/ui/Select'
import { FILL_INS, type FillKey, type FillValues } from '@/lib/email-fillins'
import { imageFits } from '@/lib/email-images'

const IMAGE_MAX = 2 * 1024 * 1024
const HIGHLIGHT = '#fde68a'
const labelOf = (key: string) => FILL_INS.find(f => f.key === key)?.label ?? key

/** A fill-in token. fillHtml (src/lib/email-fillins.ts) replaces `<span data-fill="key">` with the value at send time.
 *  With `values` (the compose preview) a token shows its value; one with no value stays amber. */
const FillIn = Node.create<{ values?: FillValues }>({
  name: 'fillIn',
  group: 'inline',
  inline: true,
  atom: true,
  addOptions() { return { values: undefined } },
  addAttributes() {
    return { key: { default: null, parseHTML: el => el.getAttribute('data-fill') } }
  },
  parseHTML() { return [{ tag: 'span[data-fill]' }] },
  renderHTML({ node }) {
    const value = this.options.values?.[node.attrs.key as FillKey]
    return ['span', { 'data-fill': node.attrs.key, class: value ? 'fill-in is-filled' : 'fill-in' }, value ?? labelOf(node.attrs.key)]
  },
  renderText({ node }) { return this.options.values?.[node.attrs.key as FillKey] ?? `{${labelOf(node.attrs.key)}}` },
})

const BLOCKS = [
  { value: 'p', label: 'Normal text' },
  { value: '1', label: 'Large heading' },
  { value: '2', label: 'Medium heading' },
  { value: '3', label: 'Small heading' },
] as const

function Tool({ label, active, onClick, children }: { label: string; active?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={active}
      // Keeps the editor's selection while the button is pressed.
      onPointerDown={e => e.preventDefault()} onClick={onClick}
      className={`p-1.5 rounded ${active ? 'bg-blue-50 text-blue-700' : 'text-gray-500 hover:text-gray-900 hover:bg-gray-100'}`}>
      {children}
    </button>
  )
}

const Sep = () => <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-gray-200" />

/** `value` and `values` are read once; to load different content or preview values, remount with a new `key`. */
export default function EmailEditor({ value, onChange, values }: { value: string; onChange: (html: string) => void; values?: FillValues }) {
  const [error, setError] = useState('')
  const [linking, setLinking] = useState<string | null>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, code: false, codeBlock: false, link: { openOnClick: false, defaultProtocol: 'https' } }),
      TextStyle, Color,
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Image.configure({ allowBase64: true }),
      FillIn.configure({ values }),
    ],
    content: value,
    editorProps: { attributes: { class: 'email-body', 'aria-label': 'Email body', 'aria-multiline': 'true', role: 'textbox' } },
    onUpdate: ({ editor }) => onChange(editor.getHTML()),
  })

  if (!editor) return <div className="min-h-[248px] rounded-lg border border-gray-200 bg-white" />
  const chain = () => editor.chain().focus()
  const color: string | undefined = editor.getAttributes('textStyle').color
  const block = BLOCKS.find(b => b.value !== 'p' && editor.isActive('heading', { level: Number(b.value) }))?.value ?? 'p'

  function setBlock(v: string) {
    if (v === 'p') chain().setParagraph().run()
    else chain().setHeading({ level: Number(v) as 1 | 2 | 3 }).run()
  }

  function applyLink(href: string) {
    const url = href.trim()
    if (!url) chain().extendMarkRange('link').unsetLink().run()
    else chain().extendMarkRange('link').setLink({ href: /^(https?:|mailto:)/i.test(url) ? url : `https://${url}` }).run()
    setLinking(null)
  }

  function addImage(file: File | undefined) {
    if (!file) return
    setError('')
    if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) return setError('Add a PNG, JPEG, GIF or WebP image.')
    if (file.size > IMAGE_MAX) return setError('Images must be 2 MB or smaller.')
    const reader = new FileReader()
    reader.onload = () => {
      const src = String(reader.result)
      if (!editor || !imageFits(editor.getHTML(), src)) return setError('Images in one email can total 7 MB at most.')
      chain().setImage({ src, alt: file.name }).run()
    }
    reader.onerror = () => setError('Could not read that image. Try again.')
    reader.readAsDataURL(file)
  }

  return (
    <div className="rounded-lg border border-gray-200 bg-white focus-within:ring-1 focus-within:ring-blue-500">
      <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5 border-b border-gray-200 px-1.5 py-1">
        <Select value={block} onChange={e => setBlock(e.target.value)} aria-label="Text size" className="text-xs border border-gray-200 rounded-lg px-2 py-1 w-36">
          {BLOCKS.map(b => <option key={b.value} value={b.value}>{b.label}</option>)}
        </Select>
        <Sep />
        <Tool label="Bold" active={editor.isActive('bold')} onClick={() => chain().toggleBold().run()}><Bold className="w-4 h-4" aria-hidden="true" /></Tool>
        <Tool label="Italic" active={editor.isActive('italic')} onClick={() => chain().toggleItalic().run()}><Italic className="w-4 h-4" aria-hidden="true" /></Tool>
        <Tool label="Underline" active={editor.isActive('underline')} onClick={() => chain().toggleUnderline().run()}><UnderlineIcon className="w-4 h-4" aria-hidden="true" /></Tool>
        <Tool label="Strikethrough" active={editor.isActive('strike')} onClick={() => chain().toggleStrike().run()}><Strikethrough className="w-4 h-4" aria-hidden="true" /></Tool>
        <label title="Text colour" className="relative p-1.5 rounded text-gray-500 hover:bg-gray-100 cursor-pointer">
          <span className="block w-4 h-4 rounded-sm border border-gray-300" style={{ background: color ?? '#1d1d1f' }} />
          <input type="color" aria-label="Text colour" value={color && /^#[0-9a-f]{6}$/i.test(color) ? color : '#1d1d1f'}
            onChange={e => chain().setColor(e.target.value).run()} className="absolute inset-0 opacity-0 cursor-pointer" />
        </label>
        <Tool label="Highlight" active={editor.isActive('highlight')} onClick={() => chain().toggleHighlight({ color: HIGHLIGHT }).run()}><Highlighter className="w-4 h-4" aria-hidden="true" /></Tool>
        <Sep />
        <Tool label="Bulleted list" active={editor.isActive('bulletList')} onClick={() => chain().toggleBulletList().run()}><List className="w-4 h-4" aria-hidden="true" /></Tool>
        <Tool label="Numbered list" active={editor.isActive('orderedList')} onClick={() => chain().toggleOrderedList().run()}><ListOrdered className="w-4 h-4" aria-hidden="true" /></Tool>
        <Tool label="Align left" active={editor.isActive({ textAlign: 'left' })} onClick={() => chain().setTextAlign('left').run()}><AlignLeft className="w-4 h-4" aria-hidden="true" /></Tool>
        <Tool label="Align centre" active={editor.isActive({ textAlign: 'center' })} onClick={() => chain().setTextAlign('center').run()}><AlignCenter className="w-4 h-4" aria-hidden="true" /></Tool>
        <Tool label="Align right" active={editor.isActive({ textAlign: 'right' })} onClick={() => chain().setTextAlign('right').run()}><AlignRight className="w-4 h-4" aria-hidden="true" /></Tool>
        <Sep />
        <Tool label="Link" active={editor.isActive('link')} onClick={() => setLinking(editor.getAttributes('link').href ?? '')}><Link2 className="w-4 h-4" aria-hidden="true" /></Tool>
        <Tool label="Quote" active={editor.isActive('blockquote')} onClick={() => chain().toggleBlockquote().run()}><Quote className="w-4 h-4" aria-hidden="true" /></Tool>
        <Tool label="Divider" onClick={() => chain().setHorizontalRule().run()}><Minus className="w-4 h-4" aria-hidden="true" /></Tool>
        <Tool label="Image (2 MB max)" onClick={() => imageInput.current?.click()}><ImagePlus className="w-4 h-4" aria-hidden="true" /></Tool>
        <Tool label="Clear formatting" onClick={() => chain().unsetAllMarks().clearNodes().run()}><RemoveFormatting className="w-4 h-4" aria-hidden="true" /></Tool>
        <Sep />
        <FillInMenu onPick={key => chain().insertContent({ type: 'fillIn', attrs: { key } }).insertContent(' ').run()} />
        <input ref={imageInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={e => { addImage(e.target.files?.[0]); e.target.value = '' }} />
      </div>
      {linking !== null && <LinkRow initial={linking} onApply={applyLink} onCancel={() => { setLinking(null); editor.commands.focus() }} />}
      {error && <p role="alert" className="px-3 pt-2 text-xs text-red-600">{error}</p>}
      <EditorContent editor={editor} />
    </div>
  )
}

function LinkRow({ initial, onApply, onCancel }: { initial: string; onApply: (href: string) => void; onCancel: () => void }) {
  const [href, setHref] = useState(initial)
  return (
    <div className="flex items-center gap-2 border-b border-gray-200 px-2 py-1.5">
      <input autoFocus value={href} onChange={e => setHref(e.target.value)} aria-label="Link address" placeholder="https://… or mailto:…"
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); onApply(href) } else if (e.key === 'Escape') { e.preventDefault(); onCancel() } }}
        className="flex-1 min-w-0 text-sm border border-gray-200 rounded-lg px-2.5 py-1 focus:outline-none focus:ring-1 focus:ring-blue-500" />
      <button type="button" onClick={() => onApply(href)} className="px-2.5 py-1 bg-blue-600 text-white text-xs font-semibold rounded-lg hover:bg-blue-700">Apply</button>
      <button type="button" onClick={onCancel} className="px-2.5 py-1 text-xs text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50">Cancel</button>
    </div>
  )
}

/** The "Fill-in" menu, also used next to the subject. */
export function FillInMenu({ onPick }: { onPick: (key: string) => void }) {
  return (
    <Select value="" onChange={e => onPick(e.target.value)} aria-label="Insert a fill-in" className="text-xs border border-gray-200 rounded-lg px-2 py-1 w-32">
      <option value="" disabled>Fill-in</option>
      {FILL_INS.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
    </Select>
  )
}

