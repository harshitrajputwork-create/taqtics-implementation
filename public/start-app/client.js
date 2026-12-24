/* Joins the client onboarding app to its link: loads what was saved, saves every change, keeps the original files and submits.
   The page runs in a sandbox with no sign-in and no browser storage (next.config.ts), so the link's token is all it has. */
(async () => {
  const E = window.Engine, $ = id => document.getElementById(id), at = `/start/${document.body.dataset.token}`, team = document.body.dataset.team === '1';
  const stop = (t, p) => { $('undo').hidden = $('reset').hidden = $('tabs').hidden = true; $('main').innerHTML = '<h2 class="t"></h2><p></p>'; $('main').querySelector('h2').textContent = t; $('main').querySelector('p').textContent = p; };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  /* text/plain keeps these simple requests, which a sandboxed page may send without a preflight */
  const post = (path, body, more) => fetch(at + path, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify(body), ...more });
  const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  const pack = async text => { const b = await through(new TextEncoder().encode(text), new CompressionStream('gzip')); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
  const unpack = async s => new TextDecoder().decode(await through(Uint8Array.from(atob(s), c => c.charCodeAt(0)), new DecompressionStream('gzip')));

  let link;
  try {
    const res = await fetch(`${at}/data${team ? '?team=1' : ''}`, { cache: 'no-store' });
    if (res.status === 404) return stop('This link does not work', 'Check that you opened the whole link, or ask your Taqtics contact for a new one.');
    if (res.status === 410) return stop('This link is closed', 'Ask your Taqtics contact if you still need to change something.');
    if (!res.ok) throw Error(res.status);
    link = await res.json();
  } catch (e) { return stop('This page could not load', 'Check your internet, then refresh the page.'); }

  const blank = () => { const st = E.newState(); st.mods = { P: link.modules.includes('processes'), T: link.modules.includes('training'), K: link.modules.includes('tickets') }; st.co.v.brand = link.company; st.co.s.brand = { you: 1 }; E.derive(st); st.made = 3; return st; };
  let st = blank();
  if (link.answers) try { const x = JSON.parse(await unpack(link.answers)); if (x.v !== 1) throw Error('version'); st = x; } catch (e) { return stop('Your saved answers could not be opened', 'Nothing is lost. Please tell your Taqtics contact.'); }

  $('team').textContent = 'You are here as the Taqtics team. What you change is saved for the client too.'; $('team').hidden = !team;
  const say = t => { $('saved').textContent = t; };
  say(link.submitted_at ? 'Submitted. You can still make changes.' : link.answers ? 'Your answers are saved' : 'Your answers save as you go');

  /* ---------- saving: one request at a time, always the newest answers ---------- */
  const own = (window.SAMPLE || []).map(x => x.name), isSample = x => x.sample || own.includes(x.name);
  const lists = s => {
    if (s.files.some(isSample)) return {};
    const x = E.stats(s), o = {}, fix = e => x.iss.filter(i => (['store-empty', 'des-empty'].includes(i.code) ? 'users' : i.e) === e).length;
    E.ENTS.forEach(e => { const rows = s.d[e].length - (e === 'stores' ? 1 : 0); if (rows > 0) o[e] = { rows, to_fix: fix(e) }; });
    const co = Object.values(s.co.v).filter(Boolean).length; if (co > 1 || Object.keys(o).length) o.company = { rows: co, to_fix: fix('company') };
    return o;
  };
  let version = link.version, latest = null, timer = 0, sending = null, stuck = false;
  async function send(submit) {
    const now = latest; latest = null; say('Saving…');
    try {
      const answers = await pack(JSON.stringify(now));
      const res = await post('/data', { version, lists: lists(now), submit: !!submit, answers });
      if (res.ok) { version = (await res.json()).version; if (!latest) say(submit ? 'Submitted. You can still make changes.' : 'All changes saved'); return true; }
      if ([404, 409, 410, 413].includes(res.status)) {
        stuck = true;
        const [t, p] = res.status === 409 ? ['Someone else changed this page', 'It was changed on another device or tab after you opened it. Reload to see the newest answers. Your last change here was not saved.']
          : res.status === 413 ? ['This is too much to save', 'Download your Excel from the Finish page and send it to your Taqtics contact.'] : ['This link was closed', 'Your last change was not saved. Ask your Taqtics contact.'];
        say('Not saved'); const d = $('dlg'); d.innerHTML = '<h2></h2><p></p><div class="acts"><button class="main" id="again">Reload</button><button id="stay">Stay here</button></div>';
        d.querySelector('h2').textContent = t; d.querySelector('p').textContent = p; if (res.status !== 409) $('again').remove(); else $('again').onclick = () => location.reload(); $('stay').onclick = () => d.close(); if (d.open) d.close(); d.showModal();
        return false;
      }
      throw Error(res.status);
    } catch (e) { latest = latest || now; say('Not saved yet. Trying again…'); return false; }
  }
  async function flush(submit) {
    clearTimeout(timer); while (sending) await sending;
    if (stuck || !latest) return false;
    sending = send(submit); const ok = await sending; sending = null;
    if (latest && !stuck) timer = setTimeout(flush, ok ? 1500 : 5000);
    return ok;
  }
  addEventListener('beforeunload', ev => { if (!stuck && (latest || sending || uploads.size)) ev.preventDefault(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && latest) flush(); });

  /* ---------- the original files, kept as they came ---------- */
  const uploads = new Set();
  async function keep(file) {
    if (!file.size) return;
    uploads.add(file); let why = '';
    for (let i = 0; i < 3; i++) {
      if (i) await wait(2000 * i);
      try {
        const res = await post('/files', { name: file.name, size: file.size }), x = await res.json();
        if (res.status >= 400 && res.status < 500) { why = x.error; break; }
        const put = await fetch(x.url, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: file });
        if (!put.ok) throw Error(put.status);
        if (!(await post('/files', { done: x.id })).ok) throw Error('not stored');
        why = ''; break;
      } catch (e) { why = 'Check your internet and add it again.'; }
    }
    uploads.delete(file);
    if (why) $('toast').textContent = `${file.name} was read, but the original file was not sent. ${why}`;
  }

  window.ONB = {
    team, st, blank, keep,
    save(s) { if (stuck) return; latest = s; if (!sending) { clearTimeout(timer); timer = setTimeout(flush, 1500); } },
    async submit(s, toast) { if (stuck) return toast('Reload the page first.'); while (uploads.size) { toast('Sending your files…'); await wait(500); } latest = s; toast(await flush(true) ? 'Submitted. The Taqtics team can see it now. You can still make changes.' : 'Could not submit. Check your internet and press Submit again.'); },
  };
  document.body.append(Object.assign(document.createElement('script'), { src: '/start-app/app.js' }));
})();
