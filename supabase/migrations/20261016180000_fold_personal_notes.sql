-- Fold the legacy one-per-person personal_notes into client_notes as personal
-- notes, so the Notes tab has one list. personal_notes stays until a later
-- cleanup drops it.
-- Runs as the table owner: RLS does not apply, and the only client_notes
-- trigger (the audit log) records a "Personal note" create with no actor and
-- no note text. client_notes.author_id references profiles, so notes from
-- people with no profile any more are skipped. Safe to run twice.
INSERT INTO public.client_notes (client_id, author_id, author_name, content, is_personal, created_at)
SELECT pn.client_id, pn.user_id, COALESCE(NULLIF(p.full_name, ''), p.email), btrim(pn.content), true, COALESCE(pn.updated_at, now())
FROM public.personal_notes pn
JOIN public.profiles p ON p.id = pn.user_id
WHERE btrim(pn.content) <> ''
  AND NOT EXISTS (
    SELECT 1 FROM public.client_notes cn
    WHERE cn.client_id = pn.client_id AND cn.author_id = pn.user_id AND cn.is_personal AND cn.content = btrim(pn.content)
  );
