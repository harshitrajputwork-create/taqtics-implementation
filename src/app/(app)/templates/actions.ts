'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { actionError, requireMutation, requireSaved } from '@/lib/mutations'
import { createAdminClient } from '@/lib/supabase/admin'
import { sanitizeEmailHtml } from '@/lib/email-html'
import { requiredText } from '@/lib/validation'

const BUCKET = 'email-files'
const TEMPLATE_FILES_MAX = 25 * 1024 * 1024
const OVER_LIMIT = "Template files can't be over 25 MB in total."
type Supabase = Awaited<ReturnType<typeof requireMutation>>['supabase']

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Paths come back from the browser and the database, so each one must be a file we named in its template's folder. */
const ownsPath = (templateId: string, path: string) =>
  UUID.test(templateId) && typeof path === 'string' && path.startsWith(`templates/${templateId}/`)
  && /^[0-9a-f-]{36}-[\w.-]+$/i.test(path.slice(`templates/${templateId}/`.length))

async function usedBytes(supabase: Supabase, templateId: string) {
  const { data: template } = await supabase.from('email_templates').select('id').eq('id', templateId).maybeSingle()
  if (!template) throw new Error('This template could not be found. Refresh and try again.')
  const { data, error } = await supabase.from('email_template_files').select('size').eq('template_id', templateId)
  if (error) throw new Error('Could not check the template files. Try again.')
  return (data ?? []).reduce((sum, f) => sum + f.size, 0)
}

export async function saveTemplateAction(input: { id?: string; name: string; subject: string; bodyHtml: string }): Promise<{ id?: string; error?: string }> {
  try {
    const { supabase, user } = await requireMutation('member')
    const name = requiredText(input.name, 'Name', 200)
    const subject = (input.subject ?? '').trim()
    if (subject.length > 500) throw new Error('Subject must be 500 characters or fewer.')
    const body_html = sanitizeEmailHtml(input.bodyHtml ?? '')
    const fields = { name, subject, body_html, updated_by: user.id, updated_at: new Date().toISOString() }
    const saved = input.id
      ? requireSaved<{ id: string }>(await supabase.from('email_templates').update(fields).eq('id', input.id).select('id').single(), 'save the template')
      : requireSaved<{ id: string }>(await supabase.from('email_templates').insert({ ...fields, created_by: user.id }).select('id').single(), 'save the template')
    revalidatePath('/templates')
    return { id: saved.id }
  } catch (e) { return actionError(e) }
}

export async function deleteTemplateAction(id: string): Promise<{ error?: string }> {
  try {
    const { supabase } = await requireMutation('member')
    const { data: files } = await supabase.from('email_template_files').select('path').eq('template_id', id)
    requireSaved(await supabase.from('email_templates').delete().eq('id', id).select('id').single(), 'delete the template')
    const paths = (files ?? []).map(f => f.path).filter(p => ownsPath(id, p))
    if (paths.length) {
      const { error } = await createAdminClient().storage.from(BUCKET).remove(paths)
      if (error) console.error('Template files could not be removed:', error.message)
    }
    revalidatePath('/templates')
    return {}
  } catch (e) { return actionError(e) }
}

export async function templateUploadUrlAction(templateId: string, name: string, size: number, contentType: string): Promise<{ path: string; token: string } | { error: string }> {
  try {
    const { supabase } = await requireMutation('member')
    requiredText(name, 'File name', 255)
    if (!Number.isInteger(size) || size <= 0) throw new Error('That file is empty.')
    if (typeof contentType !== 'string' || contentType.length > 255) throw new Error('That file type is not supported.')
    if ((await usedBytes(supabase, templateId)) + size > TEMPLATE_FILES_MAX) throw new Error(OVER_LIMIT)
    const safe = name.trim().replace(/[^\w.-]+/g, '_').slice(-100)
    const path = `templates/${templateId}/${randomUUID()}-${safe}`
    const { data, error } = await createAdminClient().storage.from(BUCKET).createSignedUploadUrl(path)
    if (error || !data) throw new Error('Could not start the upload. Try again.')
    return { path: data.path, token: data.token }
  } catch (e) { return actionError(e) }
}

export async function addTemplateFileAction(templateId: string, file: { path: string; name: string; size: number; contentType: string }): Promise<{ error?: string }> {
  try {
    const { supabase } = await requireMutation('member')
    if (!ownsPath(templateId, file.path)) throw new Error('That file does not belong to this template.')
    const name = requiredText(file.name, 'File name', 255)
    // Checked before Storage is touched: the over-limit cleanup below must never remove a file another row uses.
    // shortcut: two adds of one path at the same moment can both pass; a unique index on (template_id, path) closes that.
    const { data: existing, error: lookupError } = await supabase.from('email_template_files').select('id').eq('template_id', templateId).eq('path', file.path).maybeSingle()
    if (lookupError) throw new Error('Could not check the template files. Try again.')
    if (existing) throw new Error('That file is already attached.')
    const storage = createAdminClient().storage.from(BUCKET)
    // The size the browser reports is not trusted; the stored object's size is.
    const { data: stored, error } = await storage.info(file.path)
    if (error || !stored?.size) throw new Error('The upload did not finish. Try again.')
    if ((await usedBytes(supabase, templateId)) + stored.size > TEMPLATE_FILES_MAX) {
      await storage.remove([file.path])
      throw new Error(OVER_LIMIT)
    }
    requireSaved(await supabase.from('email_template_files').insert({
      template_id: templateId, name, path: file.path, size: stored.size, content_type: stored.contentType || file.contentType || 'application/octet-stream',
    }).select('id').single(), 'add the file')
    revalidatePath('/templates')
    return {}
  } catch (e) { return actionError(e) }
}

export async function removeTemplateFileAction(fileId: string): Promise<{ error?: string }> {
  try {
    const { supabase } = await requireMutation('member')
    const { data: file } = await supabase.from('email_template_files').select('template_id, path').eq('id', fileId).maybeSingle()
    if (!file) throw new Error('This file could not be found. Refresh and try again.')
    requireSaved(await supabase.from('email_template_files').delete().eq('id', fileId).select('id').single(), 'remove the file')
    if (ownsPath(file.template_id, file.path)) {
      const { error } = await createAdminClient().storage.from(BUCKET).remove([file.path])
      if (error) console.error('Template file could not be removed:', error.message)
    }
    revalidatePath('/templates')
    return {}
  } catch (e) { return actionError(e) }
}
