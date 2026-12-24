/* Onboarding engine: reads tables, fits them to the Taqtics template, checks every rule.
   No page code in here, so it can move into the Implementation Tracker as it is. */
(function (root) {
const HO = 'Head Office', TOP_ROLE = 'NONE - top role', TOP_USER = 'NONE - top of company';
const ALL = 'All stores', EXCEPT = 'All stores except:';
const ACCESS = ["Company Admin (sees all stores)", "Area / Regional Manager (sees their team's stores)", "Store Manager (runs one store)", "Store Staff (completes tasks)"];
const FREQ = ['Daily', 'Multiple times a day', 'Weekly', 'Monthly', 'On demand', 'One time'];
const PRIORITY = ['Highest', 'High', 'Medium', 'Low', 'Lowest'];
const FIX_IN = ['30 minutes', '1 hour', '2 hours', '4 hours', '8 hours', '1 day', '2 days', '3 days', '1 week'];
const LANGS = ['Hindi', 'Telugu', 'Arabic', 'French', 'Russian', 'Spanish', 'Portuguese', 'Turkish', 'Bahasa', 'Filipino'];
const YN = ['Yes', 'No'];

// k: key, l: label, r: required, w: weight when recognising a table, y: other names clients use
const f = (k, l, r, w, y, o) => Object.assign({ k, l, r, w, y: (y || '').split('|').filter(Boolean) }, o);
const S = {
  company: { label: 'Company', one: 'company', fields: [
    f('legal', 'Organization (legal) name', 1, 2, 'legal name|organization name|organisation name|company name|legal entity|registered name'),
    f('brand', 'Brand name', 1, 2, 'brand|trade name'),
    f('url', 'Taqtics URL you want', 1, 1, 'taqtics url|url|workspace url|subdomain'),
    f('addr1', 'Address line 1', 1, 1, 'address|head office address|registered address|ho address'),
    f('addr2', 'Address line 2', 0, 1, ''),
    f('city', 'City', 1, 1, 'ho city'), f('state', 'State', 1, 1, 'ho state'), f('country', 'Country', 1, 1, 'ho country'),
    f('zip', 'Zip / PIN', 0, 1, 'zip|pin|pin code|pincode|postal code|zip code'),
    f('phone', 'Head Office phone', 1, 1, 'phone|office phone|contact number|telephone'),
    f('web', 'Website', 0, 1, 'site url'),
    f('cc', 'Country calling code', 1, 1, 'calling code|country code|isd code'),
    f('tz', 'Timezone', 1, 1, 'time zone'),
    f('adminName', 'Admin name', 1, 2, 'admin|administrator|contact person|spoc|spoc name|point of contact'),
    f('adminEmail', 'Admin email', 1, 2, 'administrator email|contact email|spoc email|email'),
    f('adminMobile', 'Admin mobile', 1, 2, 'administrator mobile|spoc mobile|spoc number|mobile'),
    f('adminDes', 'Admin designation', 1, 2, 'spoc designation|administrator designation')] },
  stores: { label: 'Stores', one: 'store', many: 'stores', id: 'name', fields: [
    // same columns, names and order as the Taqtics store upload
    f('name', 'Store Name', 1, 3, 'store|outlet|outlet name|branch|branch name|location name|restaurant|restaurant name|shop|shop name|site|site name|cafe|cafe name|store location|unit name|property name|hotel name|ss|ss number|ss no|service station|station|station name|station number|station no|site number|location'),
    f('area', 'Area', 1, 1, 'area locality|locality|neighbourhood|neighborhood|landmark'),
    f('address', 'Address', 1, 2, 'store address|full address|addr|outlet address|complete address|address line 1|street address'),
    f('city', 'City', 1, 1.5, 'town|city name'),
    f('state', 'State', 1, 1, 'province|emirate|region state'),
    f('country', 'Country', 1, 1, 'nation'),
    f('code', 'EntityId', 0, 2, 'store code|outlet code|branch code|store id|outlet id|branch id|entityid|entity id|site code|location code|shop code|unit code'),
    f('lat', 'Latitude', 1, 2, 'lat|gps latitude', { ph: '-90 to 90' }),
    f('lng', 'Longitude', 1, 2, 'long|lng|lon|gps longitude', { ph: '-180 to 180' }),
    f('gps', 'Latitude and longitude together', 0, 2, 'coordinates|lat long|lat lng|latlong|gps|gps coordinates|google map link|google maps link|map link|google location|maps link|google maps', { hide: 1 })] },
  designations: { label: 'Designations', one: 'designation', many: 'designations', id: 'name', fields: [
    f('name', 'Designation', 1, 2, 'role|role name|job title|position name|position title|title|position|post|designation name'),
    f('reports', 'Reports to (designation)', 0, 2, 'reports to|reporting to|reporting role|reports to designation|parent role|senior|reporting designation', { hide: 1, off: 1 }),
    f('access', 'Access level', 1, 2, 'access|access rights|permission|permission level', { o: ACCESS }),
    f('notes', 'Notes', 0, 0, 'remarks|comments|responsibilities')] },
  users: { label: 'Users', one: 'user', many: 'users', id: 'email', fields: [
    f('emp', 'Employee ID', 1, 3, 'emp id|sap id|sap no|sap number|sap code|personnel number|hr id|emp code|employee code|employee no|employee number|staff id|staff code|emp no|ecode|payroll id|e code|biometric id'),
    f('full', 'Name', 1, 2, 'full name|employee name|staff name|emp name|person|person name|user name|name of employee'),
    f('first', 'First name', 0, 2, 'given name|firstname', { hide: 1 }), f('last', 'Last name', 0, 2, 'surname|family name|lastname', { hide: 1 }),
    f('email', 'Email', 1, 2, 'login email|email id|mail|mail id|e mail|email address|official email|work email|login id|login|office email|personal email'),
    f('inbox', 'Real inbox?', 0, 0, 'real inbox|valid email|valid mail|is valid email|email valid', { o: YN }),
    f('cc', 'Country code', 0, 0, 'isd|dial code'),
    f('mobile', 'Phone number', 0, 1, 'mobile|phone|mobile no|mobile number|contact|contact no|contact number|whatsapp|whatsapp number|cell|phone no'),
    f('store', 'Store', 1, 1.5, 'store name|outlet|outlet name|branch|branch name|ss number|ss no|ss|service station|station|station name|station number|station no|site number|store number|work location|location|site|place of posting|posting|restaurant|unit|shop|posted at|cafe', { list: 'stores' }),
    f('des', 'Designation', 1, 2, 'role|tenant role|job title|position name|position title|job name|title|position|post|job role', { list: 'designations' }),
    f('mgr', 'Supervisor email', 1, 2, "manager's email|manager|supervisor mail|supervisor name|reporting manager|reports to|reporting to|supervisor|line manager|manager name|manager email|reporting manager email|reporting manager name|reporting head|rm name|boss", { list: 'users' }),
    f('mgrId', 'Supervisor ID', 0, 1, 'supervisor code|manager id|manager code|manager no|line manager id|line manager code|line manager sap id|reporting manager id|reporting manager code|reporting manager no|reporting to id|rm id|rm code|manager employee id|manager emp id', { hide: 1, off: 1 }),
    f('extra', 'Other stores they can see', 0, 0, 'extra stores to view|extra stores|other stores', { sheet: 'Extra stores to view', list: 'stores', multi: 1, hide: 1, off: 1 }),
    f('place', 'City of the store', 0, 0, 'personnel area|store city|city|emirate|work city|town', { hide: 1, off: 1 })] },
  processes: { label: 'Processes', one: 'process', many: 'processes', id: 'name', mod: 'P', fields: [
    f('name', 'Process name', 1, 3, 'process|checklist|checklist name|audit name|sop|sop name|form name|checklist audit name'),
    f('type', 'Type', 1, 1, 'process type|checklist type', { o: ['Checklist', 'Audit'] }),
    f('freq', 'Frequency', 1, 2, 'how often|periodicity|schedule|cadence|recurrence', { o: FREQ }),
    f('rounds', 'Round times', 0, 1, 'rounds|timings', { ph: '11 AM, 3 PM, 6 PM' }),
    f('start', 'Start', 1, 1, 'start time|starts|opens at|from', { ph: 'e.g. 8 AM or Mon 8 AM' }),
    f('due', 'Due', 1, 1, 'due time|end time|deadline|complete by|closes at|to be done by', { ph: 'e.g. 10 AM' }),
    f('stores', 'Stores', 1, 1, 'which stores|applicable stores|outlets|branches|locations|applicable outlets', { list: 'stores', multi: 1, all: 1 }),
    f('by', 'Filled by (designations)', 1, 2, 'filled by|done by|responsible|owner|performed by|to be filled by|assigned to|responsibility', { list: 'designations', multi: 1 }),
    f('fixers', 'If a check fails, who fixes it', 1, 1, 'who fixes|escalation|escalate to|corrective action by|if a check fails who fixes it|action by', { list: 'fixers', multi: 1 }),
    f('photo', 'Photo', 0, 1, 'photo required|picture|evidence', { o: ['None', 'Only when failed', 'Always'] }),
    f('camera', 'Camera only?', 0, 1, 'camera only|live camera', { o: YN }),
    f('comment', 'Comment when failed?', 0, 1, 'comment when failed', { o: YN }),
    f('langs', 'Extra languages', 0, 1, 'languages|language', { list: 'langs', multi: 1 })] },
  training: { label: 'Training', one: 'course', many: 'courses', id: 'name', mod: 'T', fields: [
    f('topic', 'Topic', 1, 1, 'folder|subject|module|training topic|category'),
    f('name', 'Course / file name', 1, 3, 'course|course name|training|training name|video name|material|file name|video|module name|course file name|title of training'),
    f('start', 'Start date', 0, 1, 'from date|start'), f('end', 'End date', 0, 1, 'to date|end|valid till|complete before'),
    f('to', 'Assign to (designations)', 1, 1, 'assign to|assigned to|for whom|audience|who|designation|role|applicable to', { list: 'designations', multi: 1 }),
    f('stores', 'Stores', 1, 1, 'outlets|branches|applicable stores', { list: 'stores', multi: 1, all: 1 })] },
  tickets: { label: 'Tickets', one: 'ticket issue', many: 'ticket issues', id: 'issue', mod: 'K', fields: [
    f('cat', 'Category', 1, 2, 'issue category|ticket category|department'),
    f('sub', 'Sub-category', 0, 2, 'subcategory|sub category|equipment|asset'),
    f('issue', 'Issue', 1, 3, 'problem|complaint|issue name|issue type|ticket|fault|issue description|problem description'),
    f('fixer', 'Who fixes it', 1, 1.5, 'fixed by|who will fix|fix by|vendor|assigned to|responsible|who fixes|resolver|owner|handled by', { list: 'fixers', multi: 1 }),
    f('stores', 'Stores (blank = all)', 0, 1, 'stores|outlets|branches', { list: 'stores', multi: 1, all: 1 }),
    f('pri', 'Priority', 1, 2, 'severity|urgency|criticality', { o: PRIORITY }),
    f('within', 'Fix within', 1, 2, 'sla|tat|turnaround time|resolution time|fix time|time to fix|time|time limit|time needed', { free: FIX_IN })] }
};
const ENTS = ['stores', 'designations', 'users', 'processes', 'training', 'tickets'];
const fld = (e, k) => S[e].fields.find(x => x.k === k);

/* ---------- text helpers ---------- */
const str = v => v == null ? '' : String(v).replace(/[\u00a0\u200b]/g, ' ').replace(/\s+/g, ' ').trim();
const low = v => str(v).toLowerCase();
/* the same names are compared thousands of times, so remember each answer */
const memo = fn => { let m = new Map(); return v => { const k = v == null ? '' : v; let r = m.get(k); if (r === undefined) { if (m.size > 50000) m = new Map(); m.set(k, r = fn(k)); } return r; }; };
const words = memo(v => low(v).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim());
const ABBR = { mgr: 'manager', mngr: 'manager', asst: 'assistant', sr: 'senior', jr: 'junior', exec: 'executive', supv: 'supervisor', ops: 'operations', opns: 'operations', gm: 'general manager', sm: 'store manager', am: 'area manager' };
const normName = v => words(v);
const normDes = memo(v => words(v).split(' ').map(w => ABBR[w] || w).join(' ').replace(/\bin charge\b/g, 'incharge'));
const N = (e, v) => e === 'designations' ? normDes(v) : normName(v);
const title = v => str(v).replace(/[\p{L}\p{N}'’.]+/gu, w => w.length > 3 && w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w[0].toUpperCase() + w.slice(1));
const person = v => { v = str(v); return v === v.toUpperCase() && v.includes(' ') ? v.replace(/[\p{L}'’]+/gu, w => w[0] + w.slice(1).toLowerCase()) : title(v); };
const BLANK = /^(n\/?a|nil|-+|#+|null|tbd|#n\/a|vacant|open position)$/i;
const isMail = v => /^[^\s@]+@[^\s@]+$/.test(str(v));
function lev(a, b) {
  const n = b.length, p = new Uint16Array(n + 1); for (let j = 0; j <= n; j++) p[j] = j;
  for (let i = 1; i <= a.length; i++) { let d = p[0], c = a.charCodeAt(i - 1); p[0] = i; for (let j = 1; j <= n; j++) { const up = p[j]; let v = d + (c !== b.charCodeAt(j - 1) ? 1 : 0); if (up + 1 < v) v = up + 1; if (p[j - 1] + 1 < v) v = p[j - 1] + 1; p[j] = v; d = up; } }
  return p[n];
}
function brandWords(st) {
  const names = st.d.stores.filter(r => r.v.name && r.v.name !== HO).map(r => new Set(words(r.v.name).split(' ')));
  const place = new Set(st.d.stores.flatMap(r => words([r.v.area, r.v.city].join(' ')).split(' '))); // a place is never the brand
  const n = {}; names.forEach(s => s.forEach(w => n[w] = (n[w] || 0) + 1));
  const out = new Set(names.length > 2 ? Object.keys(n).filter(w => n[w] > 2 && n[w] > names.length * .6 && !place.has(w)) : []);
  words(st.co.v.brand).split(' ').forEach(w => w && out.add(w));
  ['store', 'outlet', 'branch', 'cafe', 'the'].forEach(w => out.add(w));
  return out;
}
const nums = memo(v => (v.match(/\d+/g) || []).join());
function alike(e, a, b, brand) {
  a = N(e, a); b = N(e, b); if (!a || !b) return 0; if (a === b) return 1;
  if (nums(a) !== nums(b)) return 0;
  if (e === 'stores') {
    const cut = x => x.split(' ').filter(w => !brand.has(w));
    const x = cut(a), y = cut(b); if (!x.length || !y.length) return 0;
    if (x.join('') === y.join('')) return .97;
    const [s, l] = x.length < y.length ? [x, y] : [y, x];
    if (s.every(w => l.includes(w))) return .88;
    a = x.join(' '); b = y.join(' ');
  }
  if (e === 'users') { const x = a.split(' '), y = b.split(' '), [p, q] = x.length < y.length ? [x, y] : [y, x]; if (p.length > 1 && p[0] === q[0] && p.every(w => q.includes(w))) return .8 + .02 * Math.min(p.length, 5); if (x[0][0] !== y[0][0]) return 0; }
  const big = Math.max(a.length, b.length); if (a.length !== b.length && 1 - Math.abs(a.length - b.length) / big < .5) return 0; // far too different in length to be a spelling mistake
  return Math.max(1 - lev(a, b) / Math.max(a.length, b.length), a.split(' ').sort().join(' ') === b.split(' ').sort().join(' ') ? .95 : 0);
}
/* "Koregaon Park" and "Chai Junction Koregaon Park" are one store: the short name only leaves out the brand, or is the area of the full one.
   Joined only when a single store fits, neither name was typed here, and no answer differs. Everything else is asked. */
function joinStores(st) {
  const brand = brandWords(st), list = st.d.stores.filter(r => r.v.name && r.v.name !== HO), W = r => normName(r.v.name).split(' '), typed = r => r.s.name && r.s.name.you;
  for (const a of list) {
    const w = W(a), fits = list.filter(b => { const x = W(b), more = x.slice(0, x.length - w.length); if (b === a || x.length <= w.length) return false;
      if (x.slice(-w.length).join() === w.join() && (more.every(q => brand.has(q)) || normName(b.v.area) === w.join(' '))) return true;
      return w.every(q => x.includes(q)) && x.filter(q => !w.includes(q)).every(q => brand.has(q)) && w.some(q => !brand.has(q)); });
    if (fits.length !== 1 || typed(a) || typed(fits[0]) || !w.some(q => !brand.has(q))) continue;
    const b = fits[0]; if (Object.keys(a.v).some(k => k !== 'name' && b.v[k] && normName(a.v[k]) !== normName(b.v[k])) || Object.keys(st.ok).some(k => k.startsWith('twin|') && (k.includes(a.id) || k.includes(b.id)))) continue;
    const n = a.v.name; (st.joined = (st.joined || []).filter(j => j[0] !== n)).push([n, b.v.name]); merge(st, 'stores', a.id, b.id);
  }
}
/* Other files often call a store by its EntityId ("173") where the store list gives its name: that is one store.
   Two stores can also share one name with different EntityIds. Until that is answered, people there keep the ID as their store, so nobody ends up at the wrong one. */
const oneSheet = (a, b) => !!(a.s.code && b.s.code && a.s.code.f && a.s.code.f === b.s.code.f); // one list, two IDs: two stores. Two lists may just number the same store differently, so that is asked
const ONLY_ID = /^[a-z]{0,3}[ -]?\d+$/i, typedName = r => r.s.name && r.s.name.you;
const byCode = st => { const m = new Map(); st.d.stores.forEach(r => { const k = normName(r.v.code); if (k && r.v.name && k !== normName(r.v.name)) m.set(k, m.has(k) ? null : r); }); return m; };
function joinIds(st) {
  const ids = byCode(st); if (!ids.size) return;
  st.d.stores = st.d.stores.filter(a => { const b = a.v.name && !typedName(a) && ids.get(normName(a.v.name)); if (!b || b === a) return true;
    for (const k in a.v) if (!b.v[k] && !(a.s[k] && a.s[k].g)) { b.v[k] = a.v[k]; b.s[k] = a.s[k]; } (st.byId = st.byId || []).push({ n: a.v.name, s: a.s.name, to: b.id }); return false; });
  // a number that is not in the store list: the number is its ID, the name is still to come
  if (st.byId) st.d.stores.forEach(r => { if (r.v.name && !r.v.code && !typedName(r) && ONLY_ID.test(r.v.name)) { r.v.code = r.v.name; r.s.code = Object.assign({}, r.s.name); } });
}
const wordIndex = st => { const m = new Map(); st.d.users.forEach(r => new Set(words(fullName(r)).split(' ')).forEach(w => (m.get(w) || m.set(w, []).get(w)).push(r))); return m; };
const sameName = (a, b) => { const x = words(a).split(' '), y = words(b).split(' '), [p, q] = x.length < y.length ? [x, y] : [y, x]; return p.filter(w => w.length > 2 && q.includes(w)).length > 1 || p.length > 1 && p.every(w => q.includes(w)); };
function closest(st, e, v, min, known) {
  const brand = e === 'stores' ? known || brandWords(st) : null; let best = null, s = min || .74, tie = false;
  let list = st.d[e];
  if (e === 'users' && list.length > 500) { // only people who share a word of the name
    if (!known || !known.get) known = wordIndex(st); list = [...new Set(words(v).split(' ').filter(w => w.length > 2).flatMap(w => known.get(w) || []))]; }
  for (const r of list) {
    const nm = e === 'users' ? fullName(r) : r.v[S[e].id]; if (!nm) continue;
    const x = alike(e, v, nm, brand); if (x > s) { best = r; s = x; tie = false; } else if (best && x === s) tie = true;
  }
  return tie ? null : best;
}
const fullName = r => r.v.full || '';
/* a manager given only as an ID, an email or a name: the start of their own row */
const withId = v => { const m = str(v).match(/^(.+) \(([^()]*\d[^()]*)\)$/); return m ? [m[1], m[2]] : null; };
const asUser = v => withId(v) ? { full: withId(v)[0], emp: withId(v)[1] } : isMail(v) ? { email: v.toLowerCase() } : /^\S*\d\S*$/.test(v) ? { emp: v } : { full: v };
const nameOf = (e, r) => (e === 'users' ? fullName(r) || r.v.email || r.v.emp : r.v[S[e].id]) || '(no name yet)';

/* ---------- lists of several values in one cell ---------- */
function parseMulti(v) {
  v = str(v); if (!v) return { mode: 'none', items: [] };
  const split = x => x.split(/[,;\n]+/).map(str).filter(Boolean);
  const m = v.match(/^all(?: the)?(?: stores| outlets| branches| locations)?\s*(?:except|excluding|but not|other than)\s*:?\s*(.*)$/i);
  if (m) return { mode: 'except', items: split(m[1]) };
  if (/^(all|all (the )?(stores|outlets|branches|locations)|every (store|outlet)|everywhere)$/i.test(v)) return { mode: 'all', items: [] };
  return { mode: 'list', items: split(v) };
}
const joinMulti = m => m.mode === 'all' ? ALL : m.mode === 'except' ? str(EXCEPT + ' ' + m.items.join(', ')) : m.items.join(', ');

/* ---------- state ---------- */
let seq = 1;
const newState = () => ({ v: 1, seq: 1, mods: { P: true, T: true, K: true }, files: [], co: rec(), d: { stores: [], designations: [], users: [], processes: [], training: [], tickets: [] }, ok: {}, drop: {} });
function rec() { return { id: 'r' + (seq++) + Math.random().toString(36).slice(2, 6), v: {}, s: {} }; }

/* ---------- reading a table ---------- */
const head = h => words(str(h).replace(/\*/g, '').replace(/\((auto|optional|required|if any).*?\)/i, ''));
function headScore(e, fd, h) {
  if (!h) return 0;
  const own = words(fd.l), alt = fd.y.map(words);
  if (fd.k === 'mgr' && /\b(id|code|no|number)$/.test(h) && !/e ?mail id$/.test(h)) return 0; // that is the supervisor's ID, not the supervisor
  if (['des', 'full', 'store', 'name', 'topic', 'cat', 'issue'].includes(fd.k) && /\b(id|code)$/.test(h) && !alt.includes(h)) return 0; // "Position ID" is not the position
  if (h === own || h === words(fd.l.replace(/\(.*\)/, ''))) return 1;
  const i = alt.indexOf(h); if (i >= 0) return .96 - i * .003;
  let s = 0;
  for (const a of [own, ...alt]) if (a.length > 3 && (' ' + h + ' ').includes(' ' + a + ' ')) s = Math.max(s, .55 + .3 * a.length / h.length);
  return s;
}
function mapColumns(e, heads, want) {
  const c = [];
  heads.forEach((h, i) => S[e].fields.forEach(fd => { let s = headScore(e, fd, h); if (e === want && e !== 'users' && fd.k === S[e].id && (h === 'name' || h === 'names')) s = .98; if (s >= .6) c.push([s, i, fd]); }));
  c.sort((a, b) => b[0] - a[0]);
  const map = {}, used = {}; let w = 0;
  for (const [s, i, fd] of c) if (map[i] === undefined && !used[fd.k]) { map[i] = fd.k; used[fd.k] = 1; w += s * fd.w; }
  const has = k => used[k];
  const ok = { stores: has('name') && (has('address') || has('city') || has('code') || has('lat') || has('gps') || has('area') || Object.keys(used).length === 1), designations: has('name') && (has('reports') || has('access') || Object.keys(used).length === 1),
    users: (has('first') || has('full') || has('email')) && (has('des') || has('emp') || has('store') || has('mgr') || has('mgrId') || has('email')), processes: has('name') && Object.keys(used).length > 1, training: has('name') && Object.keys(used).length > 1, tickets: has('issue') && Object.keys(used).length > 1 }[e];
  return { map, w: ok ? w : 0 };
}
const HINT = { stores: /store|outlet|branch|location|restaurant/i, designations: /designation|role|hierarch|org ?chart/i, users: /user|employee|staff|people|hr|team|manpower/i, processes: /process|checklist|audit|sop/i, training: /train|course|learning/i, tickets: /ticket|issue|complaint|maintenance/i };
const QHEAD = /^(check ?points?|questions?|checklist (points?|items?)|items? to check|parameters?|points? to check|tasks?|activity|activities|particulars|check ?list|description of check|checks?)$/;
const SKIP = /^(how to fill|checks|store map|lists|calc|lock|checklist questions|what is missing)$/;

/* grid = array of rows. Works out what the table is and which column is which. */
function readGrid(grid, sheetName, fileName, want) {
  grid = grid.map(r => (r || []).map(str));
  if (SKIP.test(words(sheetName))) return { kind: 'skip', grid: [] };
  if (!grid.some(r => r.some(Boolean))) return { kind: 'empty', grid: [] };
  let best = { w: 0 };
  const lim = Math.min(grid.length, 20);
  for (let i = 0; i < lim; i++) {
    const heads = grid[i].map(head); if (!heads.some(Boolean) || grid[i].some(x => isMail(x) || /^\+?[\d\s-]{9,}$/.test(x))) continue; // people's details, not headers
    for (const e of ENTS) {
      const m = mapColumns(e, heads, want); if (!m.w) continue;
      let w = m.w - i * .02; if (HINT[e].test(sheetName)) w += 1.6; else if (HINT[e].test(fileName)) w += .8;
      if (e === want) w += 2.2;
      if (!grid.slice(i + 1).some(r => r.some(Boolean))) w = 0;
      if (w > best.w) best = { w, e, map: m.map, h: i };
    }
  }
  const nCols = best.map ? Object.keys(best.map).length : 0;
  // label / value sheet for company details
  let kv = {}, kn = 0;
  grid.forEach(r => { const c = r.findIndex(Boolean); if (c < 0) return; const h = head(r[c]); const v = r.slice(c + 1).find(Boolean);
    for (const fd of S.company.fields) if (headScore('company', fd, h) >= .9) { kn++; if (v && !/^(required|optional|✓)$/i.test(v)) kv[fd.k] = kv[fd.k] || v; break; } });
  if (kn >= 4 && kn > nCols) return { kind: 'company', rec: kv, grid, h: 0, map: {} };
  // a checklist: one column of questions
  for (let i = 0; i < lim; i++) {
    const c = grid[i].findIndex(x => QHEAD.test(head(x)));
    if (c >= 0 && (nCols < 2 || (nCols < 3 && best.e !== 'users' && best.e !== 'stores') || best.e === 'tickets')) {
      const q = grid.slice(i + 1).map(r => r[c]).filter(x => x && x.length > 3);
      const names = want === 'processes' && /^check ?list$/.test(head(grid[i][c])) && q.reduce((n, x) => n + x.split(' ').length, 0) / q.length <= 4;
      if (q.length >= 3 && !names) return { kind: 'checklist', grid, h: i, map: {}, questions: q, title: checklistName(sheetName, fileName, grid, i) };
    }
  }
  if (best.w >= 3 && (nCols > 1 || best.e === want || HINT[best.e].test(sheetName + ' ' + fileName))) return { kind: 'table', ent: best.e, h: best.h, map: best.map, grid };
  return { kind: 'unknown', grid, h: 0, map: {} };
}
/* The client was asked for one thing, but the headers are unclear or missing.
   Look at what is in the columns instead, and let them check our matching. */
function force(sh, want) {
  let g = sh.grid.map(r => r.slice()); const wide = g.map(r => r.filter(Boolean).length), max = Math.max(...wide);
  let h = wide.findIndex(n => n >= Math.max(1, Math.ceil(max * .6)));
  const val = x => isMail(x) || /\d{3,}/.test(x) || x.length > 45, m0 = mapColumns(want, g[h].map(head), want).map;
  if (g[h].some(x => isMail(x) || /\d{5,}/.test(x)) || !Object.keys(m0).length && (g[h].some(val) || max === 1 || g.length - h < 3)) { g.splice(h, 0, Array.from({ length: Math.max(...g.map(r => r.length)) }, (_, i) => 'Column ' + (i + 1))); sh.bare = 1; }
  Object.assign(sh, { kind: 'table', ent: want, grid: g, h, map: mapColumns(want, g[h].map(head), want).map });
  infer(sh); sh.check = 1; return sh;
}
/* fill the fields still unmatched by looking at the values in the leftover columns */
function infer(sh) {
  const want = sh.ent, g = sh.grid, h = sh.h, map = sh.map, n0 = Object.keys(map).length, used = new Set(Object.values(map)), rows = g.slice(h + 1).filter(r => r.some(Boolean));
  const share = (c, t) => { const v = rows.map(r => r[c]).filter(Boolean); return v.length ? v.filter(t).length / v.length : 0; }, put = (c, k) => { if (fld(want, k) && !used.has(k) && map[c] === undefined) { map[c] = k; used.add(k); } };
  const cols = g[h].map((_, i) => i), textual = c => share(c, x => /^\p{L}[^@\d]{2,60}\d{0,3}$/u.test(x)) > .7;
  cols.forEach(c => { if (share(c, isMail) > .6) put(c, 'email'); else if (share(c, x => !!coords(x)) > .5) put(c, 'gps'); else if (share(c, x => /^\+?[\d\s-]{8,16}$/.test(x)) > .7) put(c, 'mobile'); else if (want === 'stores' && share(c, x => !!CITY[words(x)]) > .5) put(c, 'city'); else if (want === 'stores' && share(c, x => /\d/.test(x) && x.length > 14 && /[, ]/.test(x)) > .6) put(c, 'address'); else if (want === 'users' && share(c, x => /\b(manager|chef|cashier|owner|supervisor|executive|barista|waiter|helper|staff|incharge|in-charge|head)\b/i.test(x)) > .6) put(c, 'des'); else if (want === 'users' && share(c, x => /^[a-z]{0,5}[-_ ]?\d{2,8}$/i.test(x)) > .8 && !share(c, x => /^\d{1,3}$/.test(x))) put(c, 'emp'); });
  const id = want === 'users' ? 'full' : S[want].id; if (!used.has(id) && !(want === 'users' && used.has('first'))) { const c = cols.find(c => map[c] === undefined && textual(c) && new Set(rows.map(r => r[c])).size > rows.length * .6); if (c !== undefined) put(c, id); }
  if (Object.keys(map).length > n0) sh.check = 1; return sh;
}
/* A hierarchy sheet: one row per store, one column per role (Store Manager, Area Manager, SM, AM, "AM Email").
   The people in it become a users list, each reporting to the next role up in the same row. */
const RANK = [[/^(assistant|deputy) (store|outlet|branch|restaurant) manager$/, 0], [/^(store|outlet|branch|restaurant|cafe|shop|unit) (manager|head|incharge)$/, 1], [/^(assistant area|area|cluster|city|territory|area sales) (manager|head|incharge|lead)$/, 2], [/^senior area manager$/, 2.4], [/^(district|division|divisional) (manager|head)$/, 2.7], [/^(regional|region|zonal|zone|state|regional sales) (manager|head|incharge|lead|director)$/, 3], [/^(national|country|operations|national sales|general|business) (manager|head|director)$/, 4], [/^(coo|ceo|founder|owner|director|managing director)$/, 5]];
const ROLE = { sam: 'senior area manager', dm: 'district manager', am: 'area manager', sm: 'store manager', asm: 'assistant store manager', rm: 'regional manager', zm: 'zonal manager', cm: 'cluster manager', nsm: 'national sales manager', rom: 'regional manager', aom: 'area manager', 'area operations manager': 'area manager', 'regional operations manager': 'regional manager', 'operation manager': 'operations manager', 'head of operations': 'operations head' };
const PART = [['email', /\b(e ?mail( ?id| address)?|mail( id)?)\b/], ['mobile', /\b(mobile|phone|contact|whatsapp|cell)( ?(no|number))?\b/], ['emp', /\b((sap|emp|employee|staff) ?(id|code|no|number)|id|code|ecode)\b/], ['full', /\bname\b/]];
function roleOf(h) { let k = 'full', x = head(h); for (const [p, re] of PART) if (re.test(x)) { k = p; x = x.replace(re, ' '); break; } x = x.replace(/\b(of|the|s)\b/g, ' ').replace(/ +/g, ' ').trim(); x = ROLE[x] || normDes(x); const r = RANK.find(q => q[0].test(x)); return r ? { role: x, rank: r[1], k } : null; }
function unfold(sh) {
  if (!['table', 'unknown'].includes(sh.kind) || (sh.kind === 'table' && !['stores', 'users'].includes(sh.ent))) return null;
  for (let h = 0; h < Math.min(sh.grid.length, 15); h++) {
    const once = new Set(), cols = sh.grid[h].map(roleOf), roles = [...new Set(cols.filter(Boolean).map(c => c.role))]; if (roles.length < 2) continue;
    if (!sh.grid.slice(h + 1).some(r => r.some(Boolean))) continue;
    const heads = sh.grid[h].map((x, i) => cols[i] ? '' : head(x)), u = mapColumns('users', heads).map; if (Object.values(u).some(k => k === 'full' || k === 'des')) return null; // already one row per person
    const map = mapColumns('stores', heads, 'stores').map, sc = Object.keys(map).find(c => map[c] === 'name'); if (sc === undefined) continue;
    cols.forEach((c, i) => { if (!c) return; const q = c.role + c.k; if (once.has(q)) cols[i] = null; once.add(q); }); // a second table beside the first repeats the headings
    const people = new Map(), order = roles.map(r => cols.find(c => c && c.role === r)).sort((a, b) => a.rank - b.rank);
    sh.grid.slice(h + 1).forEach(r => { if (!r[sc]) return; let below = null;
      order.forEach(o => { const v = {}; cols.forEach((c, i) => { if (c && c.role === o.role && r[i] && !BLANK.test(r[i]) && !/^(vacant.*|none)$/i.test(r[i])) v[c.k] = r[i]; });
        if (v.full && isMail(v.full)) { v.email = v.email || v.full; delete v.full; } if (!v.full && !v.email && !v.emp) return;
        const key = low(v.email || v.emp || words(v.full)); let p = people.get(key); if (!p) people.set(key, p = { v: {}, role: o.role, rank: o.rank, stores: new Set() });
        for (const k in v) p.v[k] = p.v[k] || v[k]; p.stores.add(r[sc]);
        if (below && below !== p && !below.up && below.rank < p.rank) below.up = p; below = p; }); });
    if (!people.size) return null;
    const L = [...people.values()], K = ['Employee ID', 'Name', 'Email', 'Phone number', 'Store', 'Designation', 'Reporting manager'];
    return { map, h, users: [K, ...L.map(p => [p.v.emp || '', p.v.full || '', p.v.email || '', p.v.mobile || '', p.rank < 2 || p.stores.size === 1 && p.rank < 3 ? [...p.stores][0] : '', title(p.role), p.up ? p.up.v.email || p.up.v.full || p.up.v.emp : ''])] };
  }
  return null;
}
function readFor(sheets, want) {
  sheets.slice().forEach(s => { if (s.done) return; const x = unfold(s); if (!x) return; Object.assign(s, { kind: 'table', ent: 'stores', map: x.map, h: x.h, done: 1, soft: 1 });
    sheets.push({ name: s.name + ' (people)', kind: 'table', ent: 'users', grid: x.users, h: 0, done: 1, weak: 1, map: { 0: 'emp', 1: 'full', 2: 'email', 3: 'mobile', 4: 'store', 5: 'des', 6: 'mgr' } }); });
  return readWant(sheets, want); }
function readWant(sheets, want) { if (!want || want === 'company') return sheets; sheets.forEach(s => { if (s.kind === 'table' && s.ent === want) infer(s); }); if ( sheets.some(s => (s.kind === 'table' && s.ent === want) || (want === 'processes' && s.kind === 'checklist'))) return sheets;
  const u = sheets.filter(s => s.kind === 'unknown' && s.grid.length).sort((a, b) => b.grid.length - a.grid.length)[0]; if (u) force(u, want); return sheets; }
function checklistName(sheet, file, grid, h) {
  const t = grid.slice(0, h).flat().find(x => x && /checklist|audit|sop|inspection/i.test(x) && x.length < 70);
  if (t) return t;
  if (sheet && !/^sheet ?\d*$/i.test(sheet)) return sheet;
  return title(file.replace(/\.\w+$/, '').replace(/[_-]+/g, ' '));
}
/* The team's own template puts a grey example row under the headers */
function tableRows(sh) {
  const out = [], own = /^(step ?\d|processes$|training$|issue ticketing$)/i.test(sh.name || '') && sh.grid[sh.h].some(x => /\*/.test(x) || /^issues/i.test(x));
  for (let i = sh.h + 1; i < sh.grid.length; i++) {
    const g = sh.grid[i], v = {};
    if (own && i === sh.h + 1) continue;
    for (const c in sh.map) if (sh.map[c] && g[c]) v[sh.map[c]] = g[c];
    if (v.mgrId) { const n = str(v.mgr); if (!BLANK.test(v.mgrId) && !isMail(n)) v.mgr = n && !BLANK.test(n) ? `${n} (${str(v.mgrId)})` : v.mgrId; delete v.mgrId; }
    if (g.filter(Boolean).length < 1 || !Object.keys(v).length) continue;
    if (/^(grand )?total\b/i.test(g.find(Boolean))) continue;
    if (Object.keys(sh.map).every(c => !g[c] || head(g[c]) === head(sh.grid[sh.h][c]))) continue; // repeated header
    out.push({ v, row: i + 1 });
  }
  return out;
}

/* ---------- cleaning single values ---------- */
const CC = { india: ['91', 'Asia/Kolkata'], uae: ['971', 'Asia/Dubai'], 'united arab emirates': ['971', 'Asia/Dubai'], 'saudi arabia': ['966', 'Asia/Riyadh'], qatar: ['974', 'Asia/Qatar'], kuwait: ['965', 'Asia/Kuwait'], oman: ['968', 'Asia/Muscat'], bahrain: ['973', 'Asia/Bahrain'], nigeria: ['234', 'Africa/Lagos'], kenya: ['254', 'Africa/Nairobi'], singapore: ['65', 'Asia/Singapore'], malaysia: ['60', 'Asia/Kuala_Lumpur'], indonesia: ['62', 'Asia/Jakarta'], philippines: ['63', 'Asia/Manila'], 'sri lanka': ['94', 'Asia/Colombo'], bangladesh: ['880', 'Asia/Dhaka'], nepal: ['977', 'Asia/Kathmandu'], egypt: ['20', 'Africa/Cairo'], 'united kingdom': ['44', 'Europe/London'], uk: ['44', 'Europe/London'] };
const CITY = {};
Object.entries({ 'Maharashtra|India': 'pune,mumbai,navi mumbai,thane,nagpur,nashik,aurangabad,kolhapur', 'Karnataka|India': 'bengaluru,bangalore,mysuru,mysore,mangaluru,hubli', 'Tamil Nadu|India': 'chennai,coimbatore,madurai', 'Telangana|India': 'hyderabad,secunderabad,warangal', 'Andhra Pradesh|India': 'visakhapatnam,vijayawada,guntur', 'Gujarat|India': 'ahmedabad,surat,vadodara,rajkot', 'Delhi|India': 'new delhi,delhi', 'Haryana|India': 'gurugram,gurgaon,faridabad', 'Uttar Pradesh|India': 'noida,greater noida,lucknow,kanpur,agra,varanasi,ghaziabad', 'Rajasthan|India': 'jaipur,udaipur,jodhpur,kota', 'West Bengal|India': 'kolkata,howrah', 'Kerala|India': 'kochi,thiruvananthapuram,kozhikode', 'Madhya Pradesh|India': 'indore,bhopal', 'Chandigarh|India': 'chandigarh', 'Goa|India': 'panaji,panjim,margao', 'Punjab|India': 'ludhiana,amritsar,mohali', 'Odisha|India': 'bhubaneswar', 'Bihar|India': 'patna', 'Assam|India': 'guwahati', 'Dubai|UAE': 'dubai', 'Abu Dhabi|UAE': 'abu dhabi,al ain,al dhafra', 'Ajman|UAE': 'ajman', 'Ras Al Khaimah|UAE': 'ras al khaimah', 'Fujairah|UAE': 'fujairah', 'Umm Al Quwain|UAE': 'umm al quwain', 'Sharjah|UAE': 'sharjah' })
  .forEach(([k, v]) => v.split(',').forEach(c => CITY[c] = k.split('|')));

function splitPhone(v) {
  const plus = /^\s*(\+|00)/.test(v), d = v.replace(/\D/g, '').replace(/^00/, '');
  if (plus || d.length > 10) for (const c of [...new Set(Object.values(CC).map(x => x[0]))].sort((a, b) => b.length - a.length)) if (d.startsWith(c) && d.length - c.length >= 7) return { cc: c, mobile: d.slice(c.length) };
  return { mobile: d.length === 11 && d[0] === '0' ? d.slice(1) : d || v };
}
function coords(v) {
  const m = v.match(/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/) || v.match(/[?&](?:q|ll|query)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/) || v.match(/^\(?\s*(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{1,3}\.\d+)\s*\)?$/);
  return m ? [m[1], m[2]] : null;
}
function pick(list, v) { const n = words(v); return list.find(o => words(o) === n) || list.find(o => n.length > 2 && (words(o).startsWith(n) || n.startsWith(words(o)))) || null; }
function clean(e, v) {
  v = Object.assign({}, v); for (const k in v) { v[k] = str(v[k]); if (!v[k] || BLANK.test(v[k])) delete v[k]; }
  if (e === 'stores') {
    for (const k of ['gps', 'lat']) if (v[k]) { const c = coords(v[k]); if (c) { v.lat = c[0]; v.lng = c[1]; } else if (k === 'gps' && !v.lat) v.lat = v.gps; }
    delete v.gps;
    if (v.name && /^(head ?office|ho|h\.o\.?|corporate( office)?|hq)$/i.test(v.name)) v.name = HO;
  }
  if (e === 'users') {
    if (!v.full) v.full = [v.first, v.last].filter(Boolean).join(' '); v.full = person(v.full.replace(/^(mr|mrs|ms|miss|dr)\.?\s+/i, '')); if (!v.full) delete v.full; delete v.first; delete v.last;
    if (v.inbox) v.inbox = /^(y|yes|true|1|valid)$/i.test(v.inbox) ? 'Yes' : /^(n|no|false|0|invalid)$/i.test(v.inbox) ? 'No' : v.inbox;
    if (v.email) v.email = v.email.toLowerCase().replace(/^mailto:/, '');
    if (v.mobile) { const p = splitPhone(v.mobile); v.mobile = p.mobile; if (p.cc && !v.cc) v.cc = p.cc; }
    if (v.cc) v.cc = v.cc.replace(/\D/g, '');
    if (v.store && /^(head ?office|ho|h\.o\.?|corporate( office)?|hq)$/i.test(v.store)) v.store = HO;
    if (v.mgr && /^(none\b.*|self|top|top (of|most|level|management|person|boss)\b.*|no manager)$/i.test(v.mgr)) v.mgr = TOP_USER;
    if (v.mgr && isMail(v.mgr)) v.mgr = v.mgr.toLowerCase();
  }
  if (e === 'designations') {
    if (v.reports && /^(none\b.*|top|top (of|most|level|role|management|position)\b.*|no one|nobody|self)$/i.test(v.reports)) v.reports = TOP_ROLE;
    if (v.access) v.access = pick(ACCESS, v.access) || guessAccess(v.access) ;
  }
  if (e === 'processes') {
    if (v.freq) { const q = low(v.freq), t = str(v.freq).match(/\d{1,2}(?::\d\d)?\s*(?:am|pm)/ig);
      const x = pick(FREQ, q) || (/(twice|thrice|times|hourly|every \d+ h)/.test(q) ? FREQ[1] : /dai|every ?day/.test(q) ? 'Daily' : /week/.test(q) && !/fort/.test(q) ? 'Weekly' : /^month|every month/.test(q) ? 'Monthly' : /demand|need/.test(q) ? 'On demand' : /once/.test(q) ? 'One time' : null);
      if (x) { if (t && t.length > 1 && x !== 'Weekly') { v.freq = FREQ[1]; v.rounds = v.rounds || t.map(s => s.toUpperCase()).join(', '); } else { v.freq = x; if (t && !v.start) v.start = t[0].toUpperCase(); } } }
    if (v.type) v.type = /audit/i.test(v.type) ? 'Audit' : /check|sop|process/i.test(v.type) ? 'Checklist' : v.type;
    if (v.photo) v.photo = pick(['None', 'Only when failed', 'Always'], v.photo) || (/^y/i.test(v.photo) ? 'Always' : /^n/i.test(v.photo) ? 'None' : v.photo);
  }
  if (e === 'tickets') { if (v.pri) v.pri = pick(PRIORITY, v.pri) || (/^(critical|urgent|p1)$/i.test(v.pri) ? 'Highest' : /^p2$/i.test(v.pri) ? 'High' : /^(p3|normal)$/i.test(v.pri) ? 'Medium' : v.pri);
    if (v.within) { const m = low(v.within).match(/^(\d+)\s*(h|hr|hrs|hour|hours|m|min|mins|minutes|d|day|days|w|week|weeks)$/); if (m) { let n = +m[1], u = { h: 'hour', m: 'minute', d: 'day', w: 'week' }[m[2][0]]; if (u === 'hour' && n >= 24 && n % 24 === 0) { n /= 24; u = 'day'; } v.within = n + ' ' + u + (n > 1 ? 's' : ''); } } }
  return v;
}
function guessAccess(n) {
  n = normDes(n);
  if (/^(area|regional|region|cluster|zonal|zone|city|district|territory) head\b/.test(n)) return ACCESS[1];
  if (/\b(owner|founder|director|ceo|coo|cfo|md|partner|admin|president|vp|head|national)\b/.test(n)) return ACCESS[0];
  if (/\b(area|regional|region|cluster|zonal|zone|city|district|territory)\b/.test(n) || /operations manager/.test(n)) return ACCESS[1];
  if (/\b(store|station|outlet|branch|restaurant|cafe|shop|unit|general|hub) manager\b/.test(n) && !/\bassistant\b/.test(n)) return ACCESS[2];
  if (/\bmanager\b/.test(n) && !/\b(assistant|store|station)\b/.test(n)) return ACCESS[1];
  return ACCESS[3];
}

/* ---------- putting rows into the template ---------- */
function find(st, e, v, sid) {
  const free = r => !Object.values(r.s).some(s => s.f === sid);
  const by = k => v[k] && st.d[e].find(r => free(r) && r.v[k] && N(e, r.v[k]) === N(e, v[k]));
  if (e === 'users') return (v.email && st.d.users.find(r => free(r) && r.v.email === v.email)) || by('emp') || (v.full && st.d.users.find(r => free(r) && words(fullName(r)) === words(v.full) && (!r.v.email || !v.email) && (!r.v.emp || !v.emp))) || null;
  if (e === 'tickets') return st.d.tickets.find(r => free(r) && words(r.v.issue) === words(v.issue) && words(r.v.cat) === words(v.cat)) || null;
  if (e === 'stores' && v.name && v.code) { const n = normName(v.name), c = normName(v.code); // two stores can share a name, so the one with this EntityId first
    const r = st.d.stores.find(r => free(r) && normName(r.v.code) === c && [r.was, r.v.name].some(x => normName(x) === n)); if (r) return r; }
  return by(S[e].id) || (e === 'stores' && !v.name && by('code')) || null;
}
/* people already in the list before this sheet, by email, ID and name */
function peopleIndex(st) { const ix = { email: new Map(), emp: new Map(), name: new Map() }, put = (m, k, r) => { if (k && !m.has(k)) m.set(k, r); }; st.d.users.forEach(r => { put(ix.email, r.v.email, r); put(ix.emp, N('users', r.v.emp), r); const n = words(fullName(r)); if (n) (ix.name.get(n) || ix.name.set(n, []).get(n)).push(r); }); return ix; }
function fromIndex(ix, v, used) { const ok = r => r && !used.has(r) ? r : null; return ok(v.email && ix.email.get(v.email)) || ok(v.emp && ix.emp.get(N('users', v.emp))) || (v.full && (ix.name.get(words(v.full)) || []).find(r => !used.has(r) && (!r.v.email || !v.email) && (!r.v.emp || !v.emp))) || null; }
function putRow(st, e, raw, src, ix, used) {
  const v = clean(e, raw); if (!Object.keys(v).length) return null;
  let r = ix ? fromIndex(ix, v, used) : find(st, e, v, src.f);
  if (!r) { r = rec(); if (src.soft) r.soft = 1; st.d[e].push(r); } if (used) used.add(r);
  setMany(r, v, src); return r;
}
function setMany(r, v, src) {
  const sameId = v.emp && r.v.emp && low(v.emp) === low(r.v.emp);
  for (const k in v) {
    if (src.weak && r.v[k] && !(r.s[k] && r.s[k].g)) continue; // worked out from a hierarchy sheet: only fills blanks
    if (r.s[k] && r.s[k].weak && !src.weak) { r.v[k] = v[k]; r.s[k] = Object.assign({}, src); continue; }
    if (k === 'full' && sameId && r.v.full) { const a = words(r.v.full).split(' '), b = words(v.full).split(' '); if (a.some(w => w.length > 2 && b.includes(w))) { if (b.length > a.length) r.v.full = v.full; continue; } } // one person, longer and shorter name
    if (k === 'place' && r.v.place || k === 'name' && r.was && words(r.was) === words(v[k])) continue;
    if (r.v[k] && !(r.s[k] && r.s[k].g)) { if (words(r.v[k]) !== words(v[k]) && !(r.s[k] && r.s[k].you)) (r.c = r.c || {})[k] = { v: v[k], src }; continue; }
    if (r.s[k] && r.s[k].you) continue;
    r.v[k] = v[k]; r.s[k] = Object.assign({}, src);
  }
}
/* a sheet that gives the supervisor as a name or an ID: how many of them have an email anywhere in the files */
function linked(st, file, i) {
  const sh = file.sheets[i], ks = Object.values(sh.map || {}); if (sh.kind !== 'table' || sh.ent !== 'users' || !(ks.includes('mgr') || ks.includes('mgrId'))) return null;
  const by = new Map(), put = (k, u) => { if (k) (by.get(k) || by.set(k, new Set()).get(k)).add(u); }; st.d.users.forEach(u => { put(words(u.v.emp), u); put(words(fullName(u)), u); });
  const al = st.alias || {}, mails = new Map(st.d.users.map(u => [u.v.email, u])), names = new Map(), sid = sheetId(file, i);
  tableRows(sh).forEach(x => { const m = str(x.v.mgr); if (m && !BLANK.test(m) && !isMail(m)) names.set(m, 0); }); if (!names.size) return null;
  let ok = 0, away = 0, eg = null; for (const m of names.keys()) { const p = withId(m), u = (p ? [p[1], p[0]] : [m]).map(k => by.get(words(k))).find(q => q && q.size === 1), r = u && [...u][0] || mails.get(al[words(p ? p[0] : m)]); if (r && r.v.email) { ok++; if ((r.s.email || {}).f !== sid) away++; if (!eg) eg = [p ? p[0] : m, r.v.email]; } }
  return { all: names.size, ok, away, eg };
}
const sheetId = (file, i) => file.id + '#' + i;
function ingestSheet(st, file, i) {
  const sh = file.sheets[i], sid = sheetId(file, i); let n = 0;
  if (sh.kind === 'table') { const ID = ['emp', 'full', 'first', 'last', 'email'], ids = sh.ent === 'users' && Object.values(sh.map).some(k => ID.includes(k)); // a user row with no name, ID or email is one they left unfilled
    const ix = sh.ent === 'users' ? peopleIndex(st) : null, used = ix && new Set(), empty = new Map(); sh.open = 0;
    tableRows(sh).forEach(x => { if (ids && !ID.some(k => str(x.v[k]) && !BLANK.test(str(x.v[k])))) { if (ID.some(k => str(x.v[k]))) { sh.open++; if (x.v.store && !BLANK.test(str(x.v.store))) empty.set(normName(x.v.store), x); } return; } const src = { f: sid, row: x.row }; if (sh.weak) src.weak = 1; if (sh.soft) src.soft = 1; if (putRow(st, sh.ent, x.v, src, ix, used)) n++; });
    // a store where every post is vacant is still a store
    const codes = byCode(st); if (empty.size && ([...empty.keys()].some(k => codes.has(k)) || !st.d.stores.some(r => r.v.name && r.v.name !== HO && !r.auto && !r.soft))) { const have = new Set([...codes.keys(), ...st.d.stores.map(r => r.v.name), ...st.d.users.map(u => u.v.store)].filter(Boolean).map(normName)); empty.forEach((x, k) => { if (!have.has(k)) putRow(st, 'stores', { name: x.v.store, city: x.v.place }, { f: sid, row: x.row, soft: 1 }); }); } }
  else if (sh.kind === 'company') { setMany(st.co, companyClean(sh.rec), { f: sid }); n = Object.keys(sh.rec).length; }
  else if (sh.kind === 'checklist') { const p = putRow(st, 'processes', { name: sh.title }, { f: sid }); p.q = sh.questions; n = 1; }
  else if (sh.kind === 'ai') {
    if (sh.data.company) setMany(st.co, companyClean(sh.data.company), { f: sid, ai: 1 });
    for (const e of ENTS) (Array.isArray(sh.data[e]) ? sh.data[e] : []).forEach(o => {
      if (!o || typeof o !== 'object') return; const v = {};
      S[e].fields.forEach(fd => { const x = o[fd.k]; if (Array.isArray(x)) v[fd.k] = x.map(str).join(', '); else if (x != null && typeof x !== 'object') v[fd.k] = str(x); });
      const r = putRow(st, e, v, { f: sid, ai: 1 }); if (r) { n++; if (e === 'processes' && Array.isArray(o.questions) && o.questions.length) r.q = o.questions.map(str).filter(Boolean); }
    });
  }
  sh.n = n;
}
/* only the part before .taqtics.co, however it was written */
const urlName = v => str(v).toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[./]/)[0].replace(/[^\p{L}\p{N}-]+/gu, '');
function companyClean(v) {
  const o = {}; for (const fd of S.company.fields) if (str(v[fd.k])) o[fd.k] = str(v[fd.k]);
  if (o.url) o.url = urlName(o.url); if (o.cc) o.cc = o.cc.replace(/\D/g, '') || o.cc;
  if (o.adminEmail) o.adminEmail = o.adminEmail.toLowerCase(); return o;
}
/* one of our fields <- one of their columns */
function match(st, id, i, k, col) { const sh = st.files.find(q => q.id === id).sheets[i], m = Object.assign({}, sh.map); for (const c in m) if (m[c] === k) delete m[c]; if (col !== '') m[col] = k; remap(st, id, i, sh.ent, m); sh.check = 0; }
const samples = {
  stores: [['Baner Store', 'Baner', '12 Baner Road', 'Pune', 'Maharashtra', 'India', 'BN-01', '18.5590', '73.7868'], ['Dubai Mall Store', 'Downtown', 'Ground Floor, Dubai Mall', 'Dubai', 'Dubai', 'UAE', 'DM-01', '25.1972', '55.2794']],
  users: [['1001', 'Tom Hardy', 'tom@yourbrand.com', 'Yes', '91', '9800000001', 'Baner Store', 'Store Manager', 'asha@yourbrand.com'], ['1002', 'Asha Rao', 'asha@yourbrand.com', 'Yes', '91', '9800000002', 'Head Office', 'Area Manager', 'NONE - top of company']],
  designations: [['Area Manager', ACCESS[1], ''], ['Store Manager', ACCESS[2], '']],
  processes: [['Store Opening Checklist', 'Checklist', 'Daily', '', '8 AM', '10 AM', 'All stores', 'Store Manager', 'Area Manager', 'Only when failed', 'No', 'Yes', 'Hindi'], ['Monthly Store Audit', 'Audit', 'Monthly', '', '1st, 9 AM', '5th, 6 PM', 'All stores except: Dubai Mall Store', 'Store Manager', 'Area Manager', 'Always', 'Yes', 'Yes', '']],
  training: [['Hygiene', 'Hand washing video', '2027-01-04', '2027-01-31', 'Store Manager', 'All stores'], ['Service', 'Greeting a guest', '', '', 'Store Manager, Area Manager', 'All stores']],
  tickets: [['Repair & Maintenance', 'HVAC', 'AC not cooling', 'Area Manager', '', 'High', '4 hours'], ['IT', '', 'Billing machine not printing', 'Store Manager', '', 'Highest', '2 hours']] };
const shown = e => S[e].fields.filter(x => !x.hide && !x.set);
const blankSheet = e => [shown(e).map(x => x.l + (x.r && e !== 'stores' ? ' *' : ''))]; // stores: exact upload headers
function removeSheet(st, sid) {
  const strip = r => { for (const k in r.s) if (r.s[k].f === sid) { delete r.s[k]; delete r.v[k]; } if (r.c) for (const k in r.c) if (r.c[k].src.f === sid) delete r.c[k]; };
  strip(st.co); clearGuesses(st);
  for (const e of ENTS) st.d[e] = st.d[e].filter(r => { const had = Object.values(r.s).some(s => s.f === sid); strip(r); return !had || Object.keys(r.v).some(k => !(r.s[k] || {}).ok); }); // answers we worked out do not keep a row alive
}
function addFile(st, file) { file.id = file.id || 'f' + (st.seq++); st.files.push(file); whole(st, () => file.sheets.forEach((_, i) => ingestSheet(st, file, i))); return file; }
function removeFile(st, id) { const x = st.files.find(q => q.id === id); if (!x) return; whole(st, () => { x.sheets.forEach((_, i) => removeSheet(st, sheetId(x, i))); st.files = st.files.filter(q => q !== x); }); }
function remap(st, id, i, ent, map) { const x = st.files.find(q => q.id === id), sh = x.sheets[i]; whole(st, () => { removeSheet(st, sheetId(x, i)); if (ent) { sh.kind = 'table'; sh.ent = ent; sh.map = map || mapColumns(ent, sh.grid[sh.h].map(head)).map; } else { sh.kind = 'skip'; } ingestSheet(st, x, i); }); }

/* the same change for several sheets with the same columns, worked out once at the end */
function remapAll(st, L, ent, map) { const T = L.map(([id, i]) => { const x = st.files.find(q => q.id === id); return [x, i, x.sheets[i]]; }); whole(st, () => { T.forEach(([x, i]) => removeSheet(st, sheetId(x, i)));
  T.forEach(([x, i, sh]) => { if (ent) { sh.kind = 'table'; sh.ent = ent; sh.map = map ? Object.assign({}, map) : mapColumns(ent, sh.grid[sh.h].map(head)).map; } else sh.kind = 'skip'; ingestSheet(st, x, i); }); }); }

/* ---------- filling what we can work out ---------- */
function clearGuesses(st) {
  const c = r => { for (const k in r.s) if (r.s[k].g) { delete r.v[k]; delete r.s[k]; } };
  c(st.co); for (const e of ENTS) { 
    // a row we made from the users keeps its name once the client has filled something else in it
    st.d[e].forEach(r => { const nm = r.auto && Object.keys(r.s).some(k => k !== 'name' && r.v[k] && !r.s[k].g) && r.v.name, src = r.s.name; c(r); if (nm) { r.v.name = nm; r.s.name = src; } }); st.d[e] = st.d[e].filter(r => !r.auto || r.v.name); }
}
function guess(r, k, v, why) { if (!v || r.v[k] || (r.s[k] && r.s[k].you)) return; r.v[k] = v; r.s[k] = { g: why }; }
const one = a => a.length === 1 ? a[0] : null;
const most = a => { const n = {}; let b = null; a.filter(Boolean).forEach(x => { n[x] = (n[x] || 0) + 1; if (!b || n[x] > n[b]) b = x; }); return b; };
function derive(st) {
  const made = {}, d = st.d, co = st.co; st.seeded = st.seeded || {}; ['stores', 'designations'].forEach(e => { if (!d[e].some(r => r.auto)) return; st.seeded[e] = 1; const m = made[e] = { id: new Map(), at: new Map(d[e].map((r, i) => [r.id, i])) }; d[e].forEach(r => { if (r.auto && r.v.name) m.id.set(N(e, r.v.name), r.id); }); });
  clearGuesses(st);
  // Head Office always comes first
  let ho = d.stores.find(r => r.v.name === HO); if (!ho) { ho = rec(); ho.v = { name: HO, address: '(from Company Setup)' }; ho.s = { name: { sys: 1 }, address: { sys: 1 } }; }
  d.stores = [ho, ...d.stores.filter(r => r !== ho)];
  // no list of stores or designations: build it from the people
  const seed = (e, k, why) => { if (d[e].some(r => r.v.name && r.v.name !== HO && !r.auto && !r.soft && (!st.seeded[e] || Object.values(r.s).some(q => q.f && !q.soft)))) return; // they gave a list: use only that. Rows typed or renamed here do not count as one
    const seen = new Set(d[e].map(r => N(e, r.v.name)));
    d.users.forEach(u => { const x = u.v[k]; if (!x || x === HO || seen.has(N(e, x)) || st.drop[e + ':' + N(e, x)]) return; seen.add(N(e, x)); const r = rec(); r.auto = 1; r.v.name = e === 'designations' ? /[(),/&]/.test(x) ? title(x) : title(normDes(x).replace(/incharge/, 'In-charge')) : x; r.s.name = { g: why }; const old = made[e] && made[e].id.get(N(e, r.v.name)); if (old && !d[e].some(q => q.id === old)) r.id = old; d[e].push(r); st.seeded[e] = 1; });
    if (made[e]) { const p = made[e].at, w = r => p.has(r.id) ? p.get(r.id) : 1e9; d[e].sort((a, b) => w(a) - w(b)); } }; // the same rows stay in the same places
  seed('stores', 'store', 'Taken from your users list'); seed('designations', 'des', 'Taken from your users list');
  joinIds(st); joinStores(st);
  // same name, different capitals or spacing: use the spelling from the main list
  const index = {}; ['stores', 'designations'].forEach(e => { const m = index[e] = new Map(); d[e].forEach(x => { const n = N(e, x.v.name); if (x.v.name && !m.has(n)) m.set(n, x.v.name); }); });
  const times = {}; d.stores.forEach(r => { const n = normName(r.v.name); times[n] = (times[n] || 0) + 1; });
  byCode(st).forEach((r, k) => { if (r && !index.stores.has(k) && times[normName(r.v.name)] === 1) index.stores.set(k, r.v.name); });
  const canon = (e, v) => index[e].get(N(e, v)) || v;
  const people = new Map(); d.users.forEach(u => u.v.email && new Set([words(u.v.emp), words(fullName(u))]).forEach(n => people.set(n, [...(people.get(n) || []), u])));
  const mail = v => { if (!v || v === TOP_USER || isMail(v)) return v; const pr = withId(v); if (pr) { const a = people.get(words(pr[1])) || [], x = a.length === 1 ? a[0].v.email : mail(pr[0]); return isMail(x) ? x : v; } const n = words(v).replace(/^(mr|mrs|ms|miss|dr) /, ''); const m = n && people.get(n) || []; if (m.length === 1) return m[0].v.email;
    const p = v.match(/[^\s()<>,;]+@[^\s()<>,;]+/g); return p && p.length === 1 && !/ at /.test(v) ? p[0].toLowerCase() : v; };
  const multi = (r, k, fn) => { if (!r.v[k]) return; const m = parseMulti(r.v[k]); if (m.mode === 'list' && m.items.length === 1 && k === 'stores') { const g = m.items[0].match(/^all (.+?) (stores|outlets|branches)$/i); if (g) { const hit = d.stores.filter(s => s !== ho && [s.v.city, s.v.area, s.v.state].some(x => words(x) === words(g[1]))); if (hit.length) m.items = hit.map(s => s.v.name); } } m.items = [...new Set(m.items.map(fn))]; r.v[k] = joinMulti(m); };
  const fixer = v => isMail(v) ? v.toLowerCase() : index.designations.has(N('designations', v)) ? canon('designations', v) : mail(v);
  /* One file says Ravi reports to "Saif Hammad", another says he reports to ID 182032: then "Saif Hammad" is that person, for everyone else too */
  const votes = new Map(), vote = (name, to) => { const k = words((withId(name) || [name])[0]); if (!votes.has(k)) votes.set(k, new Map()); const m = votes.get(k); m.set(to, (m.get(to) || 0) + 1); };
  d.users.forEach(u => { if (u.v.store) u.v.store = canon('stores', u.v.store); if (u.v.des) u.v.des = canon('designations', u.v.des); if (u.v.mgr) u.v.mgr = mail(u.v.mgr); if (u.v.mgr && u.v.mgr === u.v.email && u.s.mgr && u.s.mgr.f) u.v.mgr = TOP_USER; /* Taqtics' own template writes the top person as their own supervisor */ if (u.c && u.c.mgr) { const w = mail(u.c.mgr.v); if (w === u.v.mgr || !isMail(w) && isMail(u.v.mgr)) { if (w !== u.v.mgr) vote(w, u.v.mgr); delete u.c.mgr; } else if (isMail(w) && !isMail(u.v.mgr)) { if (u.v.mgr) vote(u.v.mgr, w); u.v.mgr = w; u.s.mgr = u.c.mgr.src; delete u.c.mgr; } else u.c.mgr.v = w; } multi(u, 'extra', v => canon('stores', v)); });
  if (votes.size) { st.alias = st.alias || {}; const by = new Map(d.users.filter(u => u.v.email).map(u => [u.v.email, u]));
    votes.forEach((m, k) => { const [to, n] = [...m].sort((a, b) => b[1] - a[1])[0], all = [...m.values()].reduce((a, b) => a + b, 0), p = by.get(to); if (p && n > all / 2 && sameName(k, fullName(p))) st.alias[k] = to; }); }
  if (st.alias) { const live = new Set(d.users.map(u => u.v.email)); d.users.forEach(u => { if (u.v.mgr && !isMail(u.v.mgr) && u.v.mgr !== TOP_USER && !(u.s.mgr && u.s.mgr.you)) { const to = st.alias[words(u.v.mgr)]; if (to && live.has(to)) u.v.mgr = to; } }); }
  d.designations.forEach(r => { if (r.v.reports && r.v.reports !== TOP_ROLE) r.v.reports = canon('designations', r.v.reports); });
  d.processes.forEach(r => { multi(r, 'stores', v => canon('stores', v)); multi(r, 'by', v => canon('designations', v)); multi(r, 'fixers', fixer); });
  d.training.forEach(r => { multi(r, 'stores', v => canon('stores', v)); multi(r, 'to', v => canon('designations', v)); });
  d.tickets.forEach(r => { multi(r, 'stores', v => canon('stores', v)); multi(r, 'fixer', fixer); });
  // people
  const mails = new Map(d.users.filter(u => u.v.email).map(u => [u.v.email, u]));
  const lead = new Map(); d.users.forEach(x => { if (x.v.mgr) { const k = words(x.v.mgr); (lead.get(k) || lead.set(k, []).get(k)).push(x); } });
  const roots = d.users.filter(u => !u.v.mgr && u.v.email && lead.has(words(u.v.email)));
  const boss = roots.filter(u => guessAccess(u.v.des || '') === ACCESS[0]);
  if (!d.users.some(u => u.v.mgr === TOP_USER)) { const b = boss.length === 1 ? boss[0] : roots.length === 1 ? roots[0] : null; if (b) guess(b, 'mgr', TOP_USER, 'Others report to this person and no manager was given'); }
  d.users.forEach(u => { if (u.v.des && !u.v.store && [ACCESS[0], ACCESS[1]].includes(guessAccess(u.v.des))) guess(u, 'store', HO, 'Company and area roles sit at Head Office'); });
  // a manager with no store of their own: their team's store, when the whole team is in one
  d.users.forEach(u => { if (u.v.store) return; const me = [u.v.email, u.v.emp, fullName(u)].filter(Boolean).map(words), team = new Set(me.flatMap(m => lead.get(m) || []).filter(x => x !== u).map(x => x.v.store).filter(Boolean)); if (team.size === 1) guess(u, 'store', [...team][0], 'Same store as their team'); });
  // everyone at a store is listed under one city: that is the store's city
  const towns = new Map(); d.users.forEach(u => { if (u.v.place && u.v.store) (towns.get(normName(u.v.store)) || towns.set(normName(u.v.store), new Set()).get(normName(u.v.store))).add(u.v.place); });
  d.stores.forEach(r => { const t = r !== ho && towns.get(normName(r.v.name)); if (t && t.size === 1) { const c = [...t][0], q = CITY[words(c)]; guess(r, 'city', c, 'Taken from your users list'); if (q) { guess(r, 'state', q[0], 'Worked out from the city'); guess(r, 'country', q[1], 'Worked out from the city'); } } });
  const shop = new Map(d.stores.map(x => [x.v.name, x])), usual = words(co.v.country || most(d.stores.map(r => r.v.country)) || '');
  // Taqtics wants every cell filled: phone code from the store's country; an email the client gave is a real inbox, one we made is not
  d.users.forEach(u => { const s = shop.get(u.v.store), z = CC[words((s && s.v.country) || '') || usual]; if (z) guess(u, 'cc', z[0], 'Worked out from the store\'s country');
    if (isMail(u.v.email)) guess(u, 'inbox', u.made === u.v.email ? 'No' : 'Yes', u.made === u.v.email ? 'We made this email' : 'You gave this email'); });
  // designations
  const top = d.users.find(u => u.v.mgr === TOP_USER);
  const byDes = new Map(), desNames = new Set(d.designations.map(x => x.v.name)); d.users.forEach(u => { if (u.v.des) { const k = normDes(u.v.des); (byDes.get(k) || byDes.set(k, []).get(k)).push(u); } });
  d.designations.forEach(r => {
    const mine = byDes.get(normDes(r.v.name)) || [];
    if (top && mine.length < 4 && mine.includes(top) && !d.designations.some(x => x !== r && x.v.reports === TOP_ROLE)) guess(r, 'reports', TOP_ROLE, 'This is the designation at the top of your company');
    const m = most(mine.map(u => { const b = mails.get(u.v.mgr); return b && b.v.des !== u.v.des ? b.v.des : null; }));
    if (m && desNames.has(m)) guess(r, 'reports', m, 'Taken from who these people report to');
    if (r.v.name) guess(r, 'access', r.v.reports === TOP_ROLE ? ACCESS[0] : guessAccess(r.v.name), 'Worked out from the designation name');
  });
  // stores
  const country = co.v.country || most(d.stores.map(r => r.v.country));
  d.stores.forEach(r => { if (r === ho) return; const c = CITY[words(r.v.city)]; if (c) { guess(r, 'state', c[0], 'Worked out from the city'); guess(r, 'country', c[1], 'Worked out from the city'); } else if (r.v.city && country) guess(r, 'country', country, 'Same as your other stores'); });
  // company
  const cc = most(d.stores.map(r => r.v.country)); if (cc) guess(co, 'country', cc, 'Same as your stores');
  const z = CC[words(co.v.country)]; if (z) { guess(co, 'cc', z[0], 'Worked out from the country'); guess(co, 'tz', z[1], 'Worked out from the country'); }
  if (co.v.brand) guess(co, 'url', words(co.v.brand).replace(/ /g, ''), 'Made from your brand name');
  const adm = mails.get(co.v.adminEmail) || (!co.v.adminEmail && !co.v.adminName ? top : d.users.find(u => co.v.adminName && words(fullName(u)) === words(co.v.adminName)) || one(d.users.filter(u => co.v.adminName && words(fullName(u).split(' ')[0]) === words(co.v.adminName))));
  if (adm) { const why = 'Taken from your users list'; guess(co, 'adminName', fullName(adm), why); guess(co, 'adminEmail', adm.v.email, why); guess(co, 'adminMobile', adm.v.mobile, why); guess(co, 'adminDes', adm.v.des, why); }
  // processes
  d.processes.forEach(r => { const n = r.v.name || ''; guess(r, 'type', /audit|inspection/i.test(n) ? 'Audit' : n && 'Checklist', 'Worked out from the name');
    guess(r, 'freq', /\b(daily|opening|closing)\b/i.test(n) ? 'Daily' : /\bweekly\b/i.test(n) ? 'Weekly' : /\bmonthly\b/i.test(n) ? 'Monthly' : null, 'Worked out from the name'); });
  return st;
}

/* ---------- the rules ---------- */
/* spelling matches are slow to work out, so keep them until the names they were made from change */
const keptMaps = {}; const kept = (k, from) => { const sig = from.join('\n'); if (!keptMaps[k] || keptMaps[k].sig !== sig) keptMaps[k] = { sig, m: new Map() }; return keptMaps[k].m; };
function validate(st) {
  const d = st.d, out = [], add = (e, r, k, code, msg, x) => { const key = [code, r.id, k, msg].join('|'); if (!st.ok[key]) out.push(Object.assign({ e, id: r.id, k, code, msg, key }, x)); };
  const on = e => !S[e].mod || st.mods[S[e].mod];
  const storeSet = new Map([...byCode(st)].filter(x => x[1]).concat(d.stores.filter(r => r.v.name).map(r => [normName(r.v.name), r]))), desSet = new Map(d.designations.filter(r => r.v.name).map(r => [normDes(r.v.name), r]));
  const mailSet = new Map(d.users.filter(r => r.v.email).map(r => [r.v.email, r]));
  let who = null; const ourBrand = brandWords(st), nearBy = {}, sug = (e, v) => { const near = nearBy[e] = nearBy[e] || kept('near' + e, d[e].map(r => e === 'users' ? fullName(r) + '|' + r.v.email : r.v.name).concat(e === 'stores' ? [...ourBrand] : []));
    if (!near.has(v)) { const r = closest(st, e, v, 0, e === 'users' ? (who = who || wordIndex(st)) : ourBrand); near.set(v, r ? (e === 'users' ? r.v.email : r.v.name) : null); } return near.get(v); };
  S.company.fields.forEach(fd => { if (fd.r && !st.co.v[fd.k]) add('company', st.co, fd.k, 'co-miss', fd.l + ' missing'); });
  if (d.users.length && st.co.v.adminEmail && !mailSet.has(st.co.v.adminEmail)) add('company', st.co, 'adminEmail', 'co-admin', 'The admin is not in the users list yet');
  const missing = (e, r, skip) => S[e].fields.forEach(fd => { if (fd.r && !r.v[fd.k] && !(skip || []).includes(fd.k)) add(e, r, fd.k, 'miss', fd.l.replace(/ \(.*\)/, '') + ' missing'); });
  const dup = (e, k, msg, n) => { const seen = {}; d[e].forEach((r, i) => { const v = r.v[k]; if (!v) return; const x = n(v); if (seen[x] !== undefined) add(e, r, k, 'dup-' + k, msg + ' as row ' + (seen[x] + 1), { with: d[e][seen[x]].id }); else seen[x] = i; }); };
  // the manager has a row but no login email yet: that blank is already asked on their own row
  const noMail = {}; d.users.forEach(u => { if (!u.v.email) new Set([words(u.v.emp), words(fullName(u))]).forEach(n => noMail[n] = (noMail[n] || 0) + 1); });
  const waiting = v => { const p = withId(v); return p ? noMail[words(p[1])] === 1 || noMail[words(p[0])] === 1 : noMail[words(v)] === 1; };
  const people = {}; d.users.forEach(u => { const q = storeSet.get(normName(u.v.store)), s = normName(q ? q.v.name : u.v.store), t = normDes(u.v.des); people[s] = 1; people['d' + t] = 1; people[s + '|' + t] = 1; });
  // a name that is not in the main list
  const multi = (e, r, k, list, label) => { if (!r.v[k]) return; for (const v of parseMulti(r.v[k]).items) {
    if (list === 'stores' && !storeSet.has(normName(v))) add(e, r, k, 'no-store', `${label}: '${v}' is not in Stores`, { bad: v, sug: sug('stores', v), list });
    if (list === 'designations' && !desSet.has(normDes(v))) add(e, r, k, 'no-des', `${label}: '${v}' is not in Designations`, { bad: v, sug: sug('designations', v), list });
    if (list === 'fixers' && !desSet.has(normDes(v)) && !mailSet.has(v.toLowerCase())) add(e, r, k, 'no-fixer', `${label}: '${v}' is not a designation or a person in your list`, { bad: v, sug: isMail(v) ? null : sug('designations', v) || sug('users', v), list }); } };

  d.stores.forEach(r => { const ho = r.v.name === HO; missing('stores', r, ho ? ['area', 'address', 'city', 'state', 'country', 'lat', 'lng'] : r.nogps && !r.v.lat && !r.v.lng ? ['lat', 'lng'] : []);
    ['lat', 'lng'].forEach(k => { const m = gpsError(k, r.v[k]); if (m) add('stores', r, k, 'gps-bad', m); });
    if (r.v.name && !ho && d.users.length && !people[normName(r.v.name)]) add('stores', r, null, 'store-empty', 'No one works at this store yet'); });
  if (st.byId) d.stores.forEach(r => { if (r.v.name && r.v.name === r.v.code && !typedName(r)) add('stores', r, 'name', 'only-id', 'Only an ID, no store name'); });
  // only the name and the EntityId must be unique; address, map location, area, city, state and country may repeat
  dup('stores', 'name', 'Same store name', normName); dup('stores', 'code', 'Same EntityId', low);
  const brand = brandWords(st);
  const twins = e => { const a = d[e].filter(r => r.v.name && r.v.name !== HO); const m = kept('twin' + e, a.map(r => r.v.name).concat(e === 'stores' ? [...brand] : [])); if (!m.has(0)) { const L = []; a.forEach((r, i) => { for (let j = 0; j < i; j++) { const s = alike(e, r.v.name, a[j].v.name, brand); if (s < 1 && s >= (e === 'stores' ? .87 : .9)) L.push([i, j]); } }); m.set(0, L); }
    m.get(0).forEach(([i, j]) => { const r = a[i], q = a[j]; if (r.v.code && q.v.code && low(r.v.code) !== low(q.v.code) && oneSheet(r, q)) return; add(e, r, 'name', 'twin', `Looks like the same ${S[e].one} as '${q.v.name}'`, { with: q.id }); }); };
  twins('stores'); twins('designations');

  d.designations.forEach(r => { missing('designations', r);
    if (r.v.name && d.users.length && !people['d' + normDes(r.v.name)]) add('designations', r, null, 'des-empty', 'No one has this designation yet'); });
  dup('designations', 'name', 'Same designation', normDes);

  d.users.forEach(r => { missing('users', r); const v = r.v;
    if (v.email) { if (/\s/.test(v.email)) add('users', r, 'email', 'mail-bad', 'Email has a space'); else if (!v.email.includes('@')) add('users', r, 'email', 'mail-bad', 'Email has no @'); else if (/@(your)?brand\.com$/.test(v.email)) add('users', r, 'email', 'mail-bad', 'Example email copied. Use the real login'); }
    if (v.store && !storeSet.has(normName(v.store))) add('users', r, 'store', 'no-store', `Store '${v.store}' is not in Stores`, { bad: v.store, sug: sug('stores', v.store), list: 'stores', solo: 1 });
    if (v.des && !desSet.has(normDes(v.des))) add('users', r, 'des', 'no-des', `Designation '${v.des}' is not in Designations`, { bad: v.des, sug: sug('designations', v.des), list: 'designations', solo: 1 });
    if (v.mgr && v.mgr !== TOP_USER) { if (/[,;]/.test(v.mgr)) add('users', r, 'mgr', 'mgr-many', 'Only one manager allowed'); else if (v.mgr === v.email) add('users', r, 'mgr', 'mgr-self', 'This person is their own manager'); else if (!mailSet.has(v.mgr) && !waiting(v.mgr)) add('users', r, 'mgr', 'no-mgr', `Manager '${v.mgr}' is not in the users list`, { bad: v.mgr, sug: isMail(v.mgr) ? null : sug('users', withId(v.mgr) ? withId(v.mgr)[0] : v.mgr), list: 'users', solo: 1 }); }
  });
  dup('users', 'email', 'Same email', low); dup('users', 'emp', 'Same employee ID', low);
  { const seen = {}; d.users.forEach((r, i) => { const n = words(fullName(r)); if (!n) return; if (seen[n] !== undefined) { const q = d.users[seen[n]]; if ((low(q.v.email) !== low(r.v.email) || !r.v.email) && !(q.v.emp && r.v.emp && low(q.v.emp) !== low(r.v.emp))) add('users', r, 'full', 'dup-person', 'Same name as row ' + (seen[n] + 1), { with: q.id }); } else seen[n] = i; }); }
  if (d.users.length && !d.users.some(r => r.v.mgr === TOP_USER)) add('users', d.users[0], null, 'no-top', 'No one is marked as the top of the company');

  if (on('processes')) d.processes.forEach(r => { const v = r.v, od = v.freq === 'On demand', many = v.freq === FREQ[1]; missing('processes', r, od || many ? ['start', 'due'] : []);
    if (many && !v.rounds) add('processes', r, 'rounds', 'rounds', 'Round times missing'); if (v.rounds && v.freq && !many) add('processes', r, 'rounds', 'rounds-x', 'Round times are only for Multiple times a day');
    if (v.type && !fld('processes', 'type').o.includes(v.type)) add('processes', r, 'type', 'pick', `'${v.type}' is not a type we know`); if (v.freq && !FREQ.includes(v.freq)) add('processes', r, 'freq', 'pick', `'${v.freq}' is not a frequency we know`);
    multi('processes', r, 'stores', 'stores', 'Stores'); multi('processes', r, 'by', 'designations', 'Filled by'); multi('processes', r, 'fixers', 'fixers', 'Who fixes');
    parseMulti(v.langs).items.forEach(x => { if (!LANGS.some(l => low(l) === low(x))) add('processes', r, 'langs', 'lang', `Unknown language '${x}'. Use: ${LANGS.join(', ')}`); });
    if (v.stores && v.by) { const c = cover(st, r); if (!c.size && parseMulti(v.stores).mode !== 'list') add('processes', r, 'stores', 'no-stores', 'No store gets this process'); const bad = [...c].filter(x => !x[1]).map(x => x[0]); if (bad.length && d.users.length) add('processes', r, null, 'uncovered', nudge(r, bad), { bad }); } });
  if (on('processes')) dup('processes', 'name', 'Same process name', words);
  if (on('training')) d.training.forEach(r => { missing('training', r); const p = x => { const t = Date.parse(x); return isNaN(t) ? null : t; }, a = r.v.start && p(r.v.start), b = r.v.end && p(r.v.end);
    if (r.v.start && a == null) add('training', r, 'start', 'date', 'Start date is not a date'); if (r.v.end && b == null) add('training', r, 'end', 'date', 'End date is not a date'); if (a && b && b < a) add('training', r, 'end', 'date-order', 'End date is before start date');
    multi('training', r, 'to', 'designations', 'Assign to'); multi('training', r, 'stores', 'stores', 'Stores'); });
  if (on('tickets')) { d.tickets.forEach(r => { missing('tickets', r); if (r.v.pri && !PRIORITY.includes(r.v.pri)) add('tickets', r, 'pri', 'pick', `'${r.v.pri}' is not a priority we know`); multi('tickets', r, 'fixer', 'fixers', 'Who fixes it'); multi('tickets', r, 'stores', 'stores', 'Stores'); });
    const seen = {}; d.tickets.forEach((r, i) => { if (!r.v.issue) return; const x = words([r.v.cat, r.v.sub, r.v.issue].join(' ')); if (seen[x] !== undefined) add('tickets', r, 'issue', 'dup-issue', 'Same issue listed twice', { with: d.tickets[seen[x]].id }); else seen[x] = i; }); }
  ENTS.forEach(e => { if (on(e)) d[e].forEach(r => { for (const k in r.c || {}) if (!fld(e, k).off) add(e, r, k, 'conflict', `Your files give two different answers for ${fld(e, k).l.toLowerCase()}`, { a: r.v[k], b: r.c[k].v, sa: r.s[k], sb: r.c[k].src }); }); });
  for (const k in st.co.c || {}) add('company', st.co, k, 'conflict', `Your files give two different answers for ${fld('company', k).l.toLowerCase()}`, { a: st.co.v[k], b: st.co.c[k].v, sa: st.co.s[k], sb: st.co.c[k].src });
  return out;
}
/* "There is no Store Manager at Store A, so Opening Checklist will be assigned to nobody there." */
function nudge(p, bad) {
  const and = (a, w) => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' ' + w + ' ' + a[a.length - 1];
  const at = bad.length > 4 ? [...bad.slice(0, 3), (bad.length - 3) + ' more stores'] : bad;
  return `There is no ${and(parseMulti(p.v.by).items, 'or')} at ${and(at, 'and')}, so ${p.v.name || 'this process'} will be assigned to nobody there`;
}
/* store name -> true when someone there can fill this process */
function cover(st, p) {
  const m = parseMulti(p.v.stores), by = parseMulti(p.v.by).items.map(normDes), set = new Set(m.items.map(normName)), out = new Map();
  if (!p.v.stores || !p.v.by) return out;
  const staffed = new Set(st.d.users.filter(u => by.includes(normDes(u.v.des))).map(u => normName(u.v.store)));
  st.d.stores.forEach(s => { const n = normName(s.v.name); if (!n) return; const gets = m.mode === 'list' ? set.has(n) : s.v.name !== HO && !(m.mode === 'except' && set.has(n)); if (gets) out.set(s.v.name, staffed.has(n)); });
  return out;
}
function guesses(st) { const o = []; const g = (e, r) => { for (const k in r.s) if (r.s[k].g && !(S[e].fields.find(x => x.k === k) || {}).off) o.push({ e, id: r.id, k, v: r.v[k], why: r.s[k].g }); }; g('company', st.co); ENTS.forEach(e => { if (!S[e].mod || st.mods[S[e].mod]) st.d[e].forEach(r => g(e, r)); }); return o; }
/* whole parts that are still empty */
function gaps(st) { const g = []; if (st.d.stores.length < 2) g.push('stores'); if (!st.d.users.length) g.push('users'); ENTS.filter(e => S[e].mod).forEach(e => { if (st.mods[S[e].mod] && !st.d[e].length) g.push(e); }); return g; }
function stats(st) {
  const iss = validate(st), gs = guesses(st), gp = gaps(st); let filled = 0, auto = 0, need = 0;
  const cnt = (e, r) => S[e].fields.forEach(fd => { if (fd.hide) return; const v = r.v[fd.k], s = r.s[fd.k] || {}; if (s.sys) return; if (v) { filled++; if (s.f) auto++; } if (fd.r && !v) need++; });
  cnt('company', st.co); ENTS.forEach(e => { if (!S[e].mod || st.mods[S[e].mod]) st.d[e].forEach(r => cnt(e, r)); });
  return { iss, gs, gp, filled, auto, need, ready: !iss.length && !gs.length && !gp.length };
}

/* ---------- edits ---------- */
const get = (st, e, id) => e === 'company' ? st.co : st.d[e].find(r => r.id === id);
/* the same limits as the Taqtics store form */
const LIMIT = { lat: 90, lng: 180 };
function gpsError(k, v) { return !v || (/^[-+]?\d+(\.\d+)?$/.test(v) && Math.abs(+v) <= LIMIT[k]) ? '' : `${k === 'lat' ? 'Latitude' : 'Longitude'} must be a number between -${LIMIT[k]} and ${LIMIT[k]}`; }
function set(st, e, id, k, v) { const r = get(st, e, id); if (!r) return; const old = r.v[k]; v = str(v);
  if (k === 'mgr' || k === 'email' || k === 'adminEmail') { if (isMail(v)) v = v.toLowerCase(); }
  if (e === 'stores' && LIMIT[k]) { const c = coords(v), o = k === 'lat' ? 'lng' : 'lat'; if (c) { v = c[k === 'lat' ? 0 : 1]; r.v[o] = c[k === 'lat' ? 1 : 0]; r.s[o] = { you: 1 }; } }
  if (e === 'company' && k === 'url') v = urlName(v);
  if (v) r.v[k] = v; else delete r.v[k]; r.s[k] = { you: 1 }; if (r.c) delete r.c[k];
  if (r.auto && k === 'name') delete r.auto;
  // a renamed store, designation or login follows through everywhere it is used
  if (old && v && old !== v && ((k === 'name' && (e === 'stores' || e === 'designations')) || (e === 'users' && k === 'email'))) rename(st, e, old, v);
}
function rename(st, e, from, to) { const same = x => N(e, x) === N(e, from);
  ENTS.forEach(q => S[q].fields.forEach(fd => { const hit = fd.list === e || (fd.list === 'fixers' && e !== 'stores') || (q === 'designations' && fd.k === 'reports' && e === 'designations'); if (!hit) return;
    st.d[q].forEach(r => { if (!r.v[fd.k]) return; if (fd.multi) { const m = parseMulti(r.v[fd.k]); if (m.items.some(same)) { m.items = [...new Set(m.items.map(x => same(x) ? to : x))]; r.v[fd.k] = joinMulti(m); } } else if (same(r.v[fd.k])) r.v[fd.k] = to; }); }));
  if (e === 'users' && st.co.v.adminEmail === from) st.co.v.adminEmail = to; if (e === 'designations' && same(st.co.v.adminDes || '')) st.co.v.adminDes = to; }
function replaceName(st, list, from, to, more) { (list === 'fixers' ? [isMail(to) ? 'users' : 'designations'] : [list]).forEach(e => rename(st, e, from, to)); if (!more) derive(st); }
function del(st, e, id) { const r = get(st, e, id); if (r && r.auto) st.drop[e + ':' + N(e, r.v.name)] = 1; st.d[e] = st.d[e].filter(x => x.id !== id); }
/* ---------- keeping only some designations ----------
   Their users stay, with the managers above them. A store goes only when nobody who stays works there or looks after it.
   Everything left out is kept in st.out with the reason, so it can be shown, listed and brought back. */
const desKey = u => normDes(u.v.des || '');
function storeUse(st, users) { // store id -> how many of these users work there or can see it
  const by = new Map(), add = (k, r) => { k = normName(k); if (k) (by.get(k) || by.set(k, []).get(k)).push(r); }; st.d.stores.forEach(r => { add(r.v.name, r); if (r.v.code && normName(r.v.code) !== normName(r.v.name)) add(r.v.code, r); });
  const n = new Map(); users.forEach(u => { const m = parseMulti(u.v.extra), hit = new Set([u.v.store, ...(m.mode === 'list' ? m.items : [])].flatMap(x => x && by.get(normName(x)) || [])); hit.forEach(r => n.set(r.id, (n.get(r.id) || 0) + 1)); }); return n;
}
function leavePlan(st, gone, bosses) {
  const all = st.d.users, stay = new Set(all.filter(u => !gone.has(desKey(u)))), above = [];
  if (bosses) { const by = new Map(), add = (k, u) => { k = words(k); if (k) by.set(k, by.has(k) && by.get(k) !== u ? null : u); }; all.forEach(u => { add(u.v.email, u); add(u.v.emp, u); add(fullName(u), u); });
    const up = v => { if (!v || v === TOP_USER) return null; const p = withId(v); return by.get(words(v)) || p && (by.get(words(p[1])) || by.get(words(p[0]))) || null; };
    [...stay].forEach(u => { for (let b = up(u.v.mgr); b && !stay.has(b); b = up(b.v.mgr)) { stay.add(b); above.push(b); } }); }
  const users = all.filter(u => !stay.has(u)), before = storeUse(st, all), after = storeUse(st, stay), held = new Set([...stay].map(desKey));
  const stores = st.d.stores.filter(r => r.v.name !== HO && !after.has(r.id) && before.has(r.id));
  return { users, above, stores, before, des: st.d.designations.filter(r => gone.has(normDes(r.v.name || '')) && !held.has(normDes(r.v.name || ''))), kept: stay.size };
}
function leaveOut(st, gone, bosses) {
  const o = st.out = st.out || { gone: [], bosses: bosses ? 1 : 0, users: [], stores: [], designations: [], lists: [], n: {}, at: Object.fromEntries(st.d.users.filter(u => u.v.store).map(u => [u.id, u.v.store])) }; o.gone = [...new Set([...o.gone, ...gone])]; o.bosses = bosses ? 1 : 0;
  const p = leavePlan(st, new Set(o.gone), bosses), key = { users: r => words(r.v.email || r.v.emp || fullName(r) + '|' + (r.v.store || '')), stores: r => normName(r.v.name), designations: r => normDes(r.v.name) };
  p.stores.forEach(r => { o.n[key.stores(r)] = Math.max(o.n[key.stores(r)] || 0, p.before.get(r.id) || 0); });
  // processes, training and tickets stop naming what is gone
  const hit = { stores: new Set(p.stores.map(key.stores)), designations: new Set(p.des.map(key.designations)), users: new Set(p.users.map(r => words(r.v.email)).filter(Boolean)) };
  const lost = (list, x) => list === 'stores' ? hit.stores.has(normName(x)) : list === 'designations' ? hit.designations.has(normDes(x)) : list === 'fixers' ? isMail(x) ? hit.users.has(words(x)) : hit.designations.has(normDes(x)) : false;
  ['processes', 'training', 'tickets', 'users'].forEach(e => S[e].fields.filter(f => f.multi && f.list).forEach(f => st.d[e].forEach(r => { if (!r.v[f.k]) return; const m = parseMulti(r.v[f.k]), left = m.items.filter(x => !lost(f.list, x)); if (left.length === m.items.length) return;
    o.lists.push({ e, id: r.id, k: f.k, v: r.v[f.k] }); m.items = left; const v = m.mode === 'except' && !left.length ? ALL : joinMulti(m); if (v) r.v[f.k] = v; else delete r.v[f.k]; })));
  [['users', p.users], ['stores', p.stores], ['designations', p.des]].forEach(([e, L]) => { if (!L.length) return; const ids = new Set(L.map(r => r.id)), again = new Set(L.map(key[e])); st.d[e] = st.d[e].filter(r => !ids.has(r.id)); o[e] = o[e].filter(r => !again.has(key[e](r))).concat(L);
    if (e !== 'users') L.forEach(r => { if (r.auto) st.drop[e + ':' + N(e, r.v.name)] = 1; }); });
  return p;
}
/* files added, removed or matched again are worked out on the whole company, then the same teams are left out again */
function whole(st, fn) { const o = st.out; if (o) bringBack(st); fn(); derive(st); if (o) { leaveOut(st, o.gone, o.bosses); derive(st); } }
function bringBack(st) {
  const o = st.out; if (!o) return; delete st.out; ['users', 'stores', 'designations'].forEach(e => { o[e].forEach(r => { delete st.drop[e + ':' + N(e, r.v.name || '')]; }); st.d[e].push(...o[e]); });
  o.lists.slice().reverse().forEach(q => { const r = get(st, q.e, q.id); if (r) r.v[q.k] = q.v; });
  // a name shared by two stores: back to the ID that told them apart
  const times = {}; st.d.stores.forEach(r => { const n = normName(r.v.name); times[n] = (times[n] || 0) + 1; }); st.d.users.forEach(u => { if (o.at[u.id] && times[normName(u.v.store)] > 1) u.v.store = o.at[u.id]; }); derive(st);
}
function leftOut(st) { // rows for the client and for the Excel: what, name, details, why
  const o = st.out; if (!o) return []; const by = new Map(); o.users.forEach(u => by.set(desKey(u), (by.get(desKey(u)) || 0) + 1));
  return [...o.designations.map(r => ['Designation', r.v.name, '', '', '', 'You dropped this designation']),
    ...o.stores.map(r => { const n = o.n[normName(r.v.name)] || 0; return ['Store', r.v.name, r.v.code || '', '', '', n === 1 ? 'Its only user was dropped' : n ? `All ${n} of its users were dropped` : 'All its users were dropped']; }),
    ...o.users.map(u => ['User', fullName(u) || u.v.email || '', u.v.emp || '', u.v.des || '', u.v.store || '', u.v.des ? `You dropped the designation ${u.v.des}` : 'You dropped users with no designation'])];
}
const LEFT = ['What', 'Name', 'ID', 'Designation', 'Store', 'Why it was dropped'];
function merge(st, e, id, into) { const a = get(st, e, id), b = get(st, e, into); if (!a || !b) return; for (const k in a.v) if (!b.v[k]) { b.v[k] = a.v[k]; b.s[k] = a.s[k]; } if (a.q && !b.q) b.q = a.q;
  if (e === 'stores' && a.v.code && b.v.name && low(a.v.code) !== low(b.v.code)) rename(st, e, a.v.code, b.v.name); if ((e === 'stores' || e === 'designations') && a.v.name && b.v.name) rename(st, e, a.v.name, b.v.name); if (e === 'users' && a.v.email && b.v.email && a.v.email !== b.v.email) rename(st, e, a.v.email, b.v.email); del(st, e, id); }
/* two stores with one name that are not the same: the EntityId goes into the name, because Taqtics finds a user's store by its name */
function keepBoth(st, ids) { ids.forEach(id => { const r = get(st, 'stores', id); if (!r || !r.v.code || r.was) return; r.was = r.v.name; r.v.name = `${r.was} (${r.v.code})`; }); }
function addRow(st, e, v) { const r = rec(); for (const k in v || {}) { r.v[k] = v[k]; r.s[k] = { you: 1 }; } st.d[e].push(r); return r; }
function confirm(st, list) { const by = new Map(ENTS.flatMap(e => st.d[e].map(r => [r.id, r]))); list.forEach(g => { const r = by.get(g.id) || get(st, g.e, g.id); if (r && r.s[g.k] && r.s[g.k].g) { r.s[g.k] = { ok: 1 }; if (g.k === 'name') delete r.auto; } }); }

/* ---------- output in the v12 layout ---------- */
/* "Reports to" changes nothing in Taqtics, so nobody is asked for it. The sheet still needs a value: what we know, else the top role. */
function reportsTo(st, r) {
  const D = st.d.designations.filter(x => x.v.name), v = r.v.reports, top = D.find(x => x.v.reports === TOP_ROLE) || D.find(x => x.v.access === ACCESS[0]) || D[0];
  if (r === top || !top) return TOP_ROLE; return v && v !== TOP_ROLE && normDes(v) !== normDes(r.v.name) && D.some(x => normDes(x.v.name) === normDes(v)) ? v : top.v.name;
}
function exportBook(st) {
  const iss = validate(st), msg = {}; iss.forEach(i => (msg[i.id] = msg[i.id] || []).push(i.msg));
  const T = { stores: 'Step1- Stores', designations: 'Step2- Designations', users: 'Step3- Users', processes: 'Processes', training: 'Training', tickets: 'Issue Ticketing' };
  const o = [['Company Setup', [['Field', 'Your answer', 'Status'], ...S.company.fields.map(x => [x.l + (x.r ? ' *' : ''), st.co.v[x.k] || '', st.co.v[x.k] ? '✓' : x.r ? 'Required' : 'optional'])]]];
  ['stores', 'designations', 'users', 'processes', 'training', 'tickets'].forEach(e => { if (S[e].mod && !st.mods[S[e].mod]) return; const F = S[e].fields.filter(x => !x.hide || x.off), val = (r, k) => k === 'reports' ? reportsTo(st, r) : r.v[k] || '';
    o.push([T[e], [[...F.map(x => (x.sheet || x.l) + (x.r ? ' *' : '')), 'Issues (auto)'], ['Example row, leave as it is'], ...st.d[e].map(r => [...F.map(x => val(r, x.k)), (msg[r.id] || []).join('; ') || '✓ Ready'])]]); });
  if (st.mods.P) { const P = st.d.processes; o.push(['Store Map', [['Store', ...P.map(p => p.v.name || '')], ...st.d.stores.map(s => [s.v.name || '', ...P.map(p => { const c = cover(st, p); return c.has(s.v.name) ? c.get(s.v.name) ? '✓' : '✗' : ''; })])]]);
    const q = P.flatMap(p => (p.q || []).map((x, i) => [p.v.name, i + 1, x])); if (q.length) o.push(['Checklist questions', [['Process', '#', 'Question'], ...q]]); }
  o.push(['What is missing', [['Part', 'Row', 'What is missing'], ...iss.map(i => [S[i.e].label, i.e === 'company' ? '' : nameOf(i.e, get(st, i.e, i.id)), i.msg])]]);
  if (st.out) o.push(['Dropped', [LEFT, ...leftOut(st)]]);
  return o;
}
/* Taqtics rejects empty cells. A client may leave EntityId out, so the upload file gets a new, unused one. */
const UP = ['Store Name', 'Area', 'Address', 'City', 'State', 'Country', 'EntityId', 'Latitude', 'Longitude', 'Store Radius', 'Store-Status'];
const RADIUS = '100', NO_GPS = '0'; // our settings: the client is never asked for a radius, and 0, 0 (the Taqtics default) means "no location given"
function storesUpload(st) {
  const used = new Set(st.d.stores.map(r => low(r.v.code)).filter(Boolean)); let n = 0;
  const id = () => { let x; do x = 'ST-' + String(++n).padStart(3, '0'); while (used.has(low(x))); return x; };
  const gps = v => v.lat && v.lng && !gpsError('lat', v.lat) && !gpsError('lng', v.lng) ? [v.lat, v.lng] : [NO_GPS, NO_GPS];
  return [UP, ...st.d.stores.filter(r => r.v.name !== HO).map(({ v }) => [v.name, v.area, v.address, v.city, v.state, v.country, v.code || id(), ...gps(v), RADIUS, 'Active'].map(x => x || ''))];
}
/* the exact Taqtics user upload format */
const UPU = [['Employee Id', 'emp'], ['Name', 'full'], ['Email', 'email'], ['Valid Email', 'inbox'], ['Country Code', 'cc'], ['Phone Number', 'mobile'], ['Store Name', 'store'], ['Tenant Role', 'des'], ['Supervisor Email', 'mgr']];
/* Supervisor Email holds an email or nothing: a name still waiting for a match is left out and counted in the notes */
const usersUpload = (st, ids = byCode(st), shop = v => { const r = ids.get(normName(v)); return r ? r.v.name : v; }) => [UPU.map(x => x[0]), ...st.d.users.map(r => UPU.map(([, k]) => k === 'store' ? shop(r.v.store || '') : k !== 'mgr' ? r.v[k] || '' : r.v.mgr === TOP_USER ? r.v.email || '' : isMail(r.v.mgr) ? r.v.mgr : ''))];
function uploadNotes(st) { const g = storesUpload(st).slice(1); return { made: st.d.stores.filter(r => r.v.name !== HO && !r.v.code).length, nogps: g.filter(r => r[7] === NO_GPS && r[8] === NO_GPS).length, empty: UP.map((c, i) => [c, g.filter(r => !r[i]).length]).filter(x => x[1]), users: UPU.map(([c], i) => [c, usersUpload(st).slice(1).filter(r => !r[i]).length]).filter(x => x[1]) }; }

const E = { S, ENTS, HO, TOP_ROLE, TOP_USER, ALL, EXCEPT, ACCESS, LANGS, newState, readGrid, readFor, addFile, linked, ingestSheet, removeFile, remap, remapAll, match, samples, shown, blankSheet, derive, validate, guesses, gaps, stats, get, set, del, merge, keepBoth, addRow, confirm, replaceName, cover, nudge, parseMulti, joinMulti, nameOf, fullName, fld, str, words, exportBook, storesUpload, usersUpload, uploadNotes, asUser, gpsError, coords, mapColumns, head, sheetId, desKey, leavePlan, leaveOut, leftOut, bringBack, LEFT, whole };
if (typeof module !== 'undefined') module.exports = E; else root.Engine = E;
})(this);
