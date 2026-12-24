import { cookies } from 'next/headers'
import { getSessionUser } from '@/lib/supabase/server'
import { isToken } from '@/lib/onboarding-client'

/** The client onboarding page (public/start-app). It holds nothing itself; client.js asks for the link's data. */
export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  // A signed-in teammate opening the page must not count as the client opening it. Clients carry no cookies.
  const signedIn = (await cookies()).getAll().some(c => c.name.startsWith('sb-')) && !!(await getSessionUser()).user
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Taqtics client onboarding</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600&display=swap" rel="stylesheet">
<link href="/start-app/style.css" rel="stylesheet">
</head><body data-token="${isToken(token) ? token : '0'}" data-team="${signedIn ? 1 : 0}">
<header><div class="in top"><div><h1>Client onboarding</h1><p id="who">Give us what you already have. We fit it to Taqtics and tell you what is missing.</p><p id="team" hidden></p></div>
<div class="acts"><span id="saved" role="status"></span><button id="undo" class="ghost" disabled>Undo</button><button id="reset" class="ghost">Start over</button></div></div>
<nav class="in" id="tabs" aria-label="Steps"></nav></header>
<input type="file" id="pick" multiple accept=".xlsx,.xlsm,.xls,.csv,.tsv,.ods,.pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp" aria-label="Choose files">
<main class="in" id="main"><p>Loading…</p></main>
<dialog id="dlg"></dialog><div id="toast" role="status"></div>
<script src="/start-app/lib/xlsx.full.min.js"></script><script src="/start-app/engine.js"></script><script src="/start-app/sample.js"></script><script src="/start-app/client.js"></script>
</body></html>`
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })
}
