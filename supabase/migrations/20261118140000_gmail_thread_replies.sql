-- Gmail thread replies: each connection records the scopes Google granted (NULL on older rows, read as send-only),
-- and a sent email records its Cc addresses and, for a reply, the Gmail thread it went into.
BEGIN;

ALTER TABLE public.gmail_connections ADD COLUMN scopes text;

ALTER TABLE public.sent_emails
  ADD COLUMN cc_emails text[] NOT NULL DEFAULT '{}',
  ADD COLUMN gmail_thread_id text;

COMMIT;
