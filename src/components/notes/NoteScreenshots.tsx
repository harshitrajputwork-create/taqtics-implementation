'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, ImagePlus, Loader2, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { noteImageUploadUrlAction } from '@/app/(app)/note-image-actions'
import { NOTE_IMAGE_ACCEPT, NOTE_IMAGE_BUCKET, NOTE_IMAGE_EXTENSIONS, NOTE_IMAGE_MAX_BYTES, NOTE_IMAGE_MAX_COUNT, NOTE_IMAGE_TOO_BIG, NOTE_IMAGE_WRONG_TYPE, noteImageHref } from '@/lib/note-images'

type Shot = { key: string; preview: string; path: string | null; failed: boolean }

/** True when a paste or drop carries image files (so the text box doesn't also get them). */
export function imageFiles(data: DataTransfer | null): File[] {
  return Array.from(data?.files ?? []).filter(f => f.type.startsWith('image/'))
}

/**
 * Screenshots waiting in the note box. Each one uploads as soon as it is added, straight to
 * private storage, so posting only sends the paths.
 */
export function useNoteScreenshots(kind: 'client' | 'trial', accountId: string) {
  const [shots, setShots] = useState<Shot[]>([])
  const [error, setError] = useState<string | null>(null)
  const live = useRef(shots)
  live.current = shots
  useEffect(() => () => { for (const s of live.current) URL.revokeObjectURL(s.preview) }, [])

  const add = useCallback((files: File[]) => {
    setError(null)
    const room = NOTE_IMAGE_MAX_COUNT - live.current.length
    if (room <= 0) { setError(`Add up to ${NOTE_IMAGE_MAX_COUNT} screenshots to one note.`); return }
    if (files.length > room) setError(`Only ${NOTE_IMAGE_MAX_COUNT} screenshots fit on one note; the rest were left out.`)
    for (const file of files.slice(0, room)) {
      if (!NOTE_IMAGE_EXTENSIONS[file.type]) { setError(NOTE_IMAGE_WRONG_TYPE); continue }
      if (file.size > NOTE_IMAGE_MAX_BYTES) { setError(NOTE_IMAGE_TOO_BIG); continue }
      const key = `${Date.now()}-${Math.random()}`
      setShots(prev => [...prev, { key, preview: URL.createObjectURL(file), path: null, failed: false }])
      void (async () => {
        let path: string | null = null
        try {
          const target = await noteImageUploadUrlAction(kind, accountId, file.type, file.size)
          if ('error' in target) setError(target.error)
          else {
            const { error: uploadError } = await createClient().storage.from(NOTE_IMAGE_BUCKET).uploadToSignedUrl(target.path, target.token, file, { contentType: file.type })
            if (uploadError) setError('A screenshot could not be uploaded. Check your connection and add it again.')
            else path = target.path
          }
        } catch { setError('A screenshot could not be uploaded. Check your connection and add it again.') }
        setShots(prev => prev.map(s => s.key === key ? { ...s, path, failed: !path } : s))
      })()
    }
  }, [kind, accountId])

  const remove = useCallback((key: string) => {
    setShots(prev => {
      const gone = prev.find(s => s.key === key)
      if (gone) URL.revokeObjectURL(gone.preview)
      return prev.filter(s => s.key !== key)
    })
  }, [])

  const clear = useCallback(() => {
    for (const s of live.current) URL.revokeObjectURL(s.preview)
    setShots([]); setError(null)
  }, [])

  const uploading = shots.some(s => !s.path && !s.failed)
  const paths = shots.flatMap(s => s.path ? [s.path] : [])
  /** Paste and drop handlers for the whole note box. */
  const boxHandlers = {
    onPaste: (e: React.ClipboardEvent) => { const files = imageFiles(e.clipboardData); if (files.length) { e.preventDefault(); add(files) } },
    onDragOver: (e: React.DragEvent) => { if (Array.from(e.dataTransfer.items).some(i => i.kind === 'file')) e.preventDefault() },
    onDrop: (e: React.DragEvent) => { const files = imageFiles(e.dataTransfer); if (files.length) { e.preventDefault(); add(files) } },
  }
  return { shots, paths, uploading, error, add, remove, clear, boxHandlers }
}

/** The attach button for the note box's toolbar row. */
export function AttachScreenshotButton({ onFiles, disabled, className = '' }: { onFiles: (files: File[]) => void; disabled?: boolean; className?: string }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <button type="button" onClick={() => input.current?.click()} disabled={disabled} title="Add a screenshot (or paste one into the note with Ctrl+V)"
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 ${className}`}>
        <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />Screenshot
      </button>
      <input ref={input} type="file" accept={NOTE_IMAGE_ACCEPT} multiple hidden aria-label="Choose screenshots"
        onChange={e => { onFiles(Array.from(e.target.files ?? [])); e.target.value = '' }} />
    </>
  )
}

/** Thumbnails of the screenshots waiting to be posted, each with a remove button. */
export function PendingScreenshots({ shots, onRemove }: { shots: Shot[]; onRemove: (key: string) => void }) {
  if (!shots.length) return null
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Screenshots to post">
      {shots.map((s, i) => (
        <li key={s.key} className={`relative w-24 h-16 rounded-lg border overflow-hidden bg-gray-50 ${s.failed ? 'border-red-300' : 'border-gray-200'}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the file before upload */}
          <img src={s.preview} alt={`Screenshot ${i + 1}`} className={`w-full h-full object-cover ${s.path ? '' : 'opacity-50'}`} />
          {!s.path && !s.failed && <Loader2 className="absolute inset-0 m-auto w-4 h-4 animate-spin text-gray-600" aria-label="Uploading" />}
          {s.failed && <span className="absolute inset-x-0 bottom-0 bg-red-600 text-white text-[10px] text-center">Not uploaded</span>}
          <button type="button" onClick={() => onRemove(s.key)} aria-label={`Remove screenshot ${i + 1}`} title="Remove" style={{ minHeight: 0 }}
            className="absolute top-0.5 right-0.5 p-0.5 rounded-full bg-gray-900/70 text-white hover:bg-gray-900">
            <X className="w-3 h-3" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  )
}

/** A posted note's screenshots: thumbnails that open full size. */
export function NoteScreenshots({ noteId, paths }: { noteId: string; paths: string[] | null | undefined }) {
  const [open, setOpen] = useState<number | null>(null)
  const count = paths?.length ?? 0
  useEffect(() => {
    if (open === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(null)
      if (e.key === 'ArrowRight') setOpen(i => i === null ? i : (i + 1) % count)
      if (e.key === 'ArrowLeft') setOpen(i => i === null ? i : (i + count - 1) % count)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, count])
  if (!count) return null
  return (
    <>
      <div className="mt-1.5 flex flex-wrap gap-2">
        {paths!.map((_, i) => (
          <button key={i} type="button" onClick={() => setOpen(i)} aria-label={`Open screenshot ${i + 1} of ${count}`}
            className="w-36 h-24 rounded-lg border border-gray-200 overflow-hidden bg-gray-50 hover:border-gray-400 hover:shadow-sm transition">
            {/* eslint-disable-next-line @next/next/no-img-element -- served through a private short-lived link */}
            <img src={noteImageHref(noteId, i)} alt={`Screenshot ${i + 1}`} loading="lazy" className="w-full h-full object-cover" />
          </button>
        ))}
      </div>
      {open !== null && (
        <div role="dialog" aria-modal="true" aria-label={`Screenshot ${open + 1} of ${count}`} onClick={() => setOpen(null)}
          className="fixed inset-0 z-50 bg-gray-950/85 flex items-center justify-center p-6">
          {/* eslint-disable-next-line @next/next/no-img-element -- served through a private short-lived link */}
          <img src={noteImageHref(noteId, open)} alt={`Screenshot ${open + 1}`} onClick={e => e.stopPropagation()} className="max-w-full max-h-full rounded-lg shadow-2xl bg-white" />
          <div className="absolute top-4 right-4 flex items-center gap-2" onClick={e => e.stopPropagation()}>
            <a href={noteImageHref(noteId, open)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 text-white text-xs hover:bg-white/20"><ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />Open</a>
            <button type="button" onClick={() => setOpen(null)} aria-label="Close" className="p-1.5 rounded-lg bg-white/10 text-white hover:bg-white/20"><X className="w-4 h-4" aria-hidden="true" /></button>
          </div>
          {count > 1 && (
            <>
              <button type="button" aria-label="Previous screenshot" onClick={e => { e.stopPropagation(); setOpen((open + count - 1) % count) }} className="absolute left-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20"><ChevronLeft className="w-5 h-5" aria-hidden="true" /></button>
              <button type="button" aria-label="Next screenshot" onClick={e => { e.stopPropagation(); setOpen((open + 1) % count) }} className="absolute right-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20"><ChevronRight className="w-5 h-5" aria-hidden="true" /></button>
              <span className="absolute bottom-4 text-white/80 text-xs">{open + 1} / {count}</span>
            </>
          )}
        </div>
      )}
    </>
  )
}
