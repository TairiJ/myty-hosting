(() => {
  const $ = (id) => document.getElementById(id);
  const state = { personas: {}, persona: null, user: null, mode: 'login', chatAction: 'ask', calYear: new Date().getFullYear(), calMonth: new Date().getMonth(), notes: [], busy: false };
  const CAT_LABELS = { little_thing: 'Little thing', date: 'Important date', preference: 'Preference / hobby', chat: 'Chat', voice: 'Voice / call' };
  const ORB_COLOR = { jason: 'var(--violet)', lucia: 'var(--rose)' };
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  async function api(path, method = 'GET', body) {
    const opts = { method, headers: {}, credentials: 'same-origin' };
    if (method !== 'GET') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body === undefined ? {} : body);
    }
    let res;
    try { res = await fetch(path, opts); } catch { throw new Error('Could not reach the server. Check your connection and try again.'); }
    let data = {};
    try { data = await res.json(); } catch { /* empty body */ }
    if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
    return data;
  }

  function el(tag, attrs = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else n.setAttribute(k, v);
    }
    for (const kid of kids) n.append(kid);
    return n;
  }

  const me = () => state.personas[state.persona];
  const partner = () => me().partner;
  const signed = () => Boolean(state.user);

  // ---------- chat ----------
  function scrollDown() { const t = $('thread'); t.scrollTop = t.scrollHeight; }

  function say(role, ...kids) {
    const b = el('div', { class: 'bubble ' + role });
    for (const k of kids) b.append(k);
    $('thread').append(b);
    scrollDown();
    return b;
  }

  function greeting() {
    $('thread').replaceChildren();
    $('resetChat').hidden = true;
    const p = me();
    let text;
    if (signed()) {
      const n = state.notes.length;
      text = n
        ? `Welcome back, ${state.user.username}. I have ${n} of your notes about them. Ask me anything, or switch to "Save to knowledge" (or type "Remember: ...") to add dates, preferences, or little things.`
        : `Welcome, ${state.user.username}. Your notes about them are empty. Add a note, import a chat/voice memo, or type "Remember: ..." right here.`;
    } else {
      text = `Hi ${p.name}. These are demo notes about ${partner()}, written from public information. Ask me anything, or tap a question below.`;
    }
    say('ai', el('p', { text }));
    enableChips(true);
  }

  function enableChips(on) { for (const c of document.querySelectorAll('#promptChips .chip')) c.disabled = !on; }

  function flashNote(id) {
    const li = document.querySelector(`[data-note-id="${CSS.escape(id)}"]`);
    if (!li) return;
    li.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'nearest' });
    li.classList.add('flash');
    setTimeout(() => li.classList.remove('flash'), 1600);
  }

  function quote(h) {
    const who = h.kind === 'mine' ? 'Your note' : 'A demo note';
    return el('p', { text: `${who} says: “${h.text}”` });
  }

  function answerFor(data) {
    const frag = [];
    if (!data.hits.length) {
      frag.push(el('p', {
        text: signed()
          ? `I don’t have anything about that in your notes yet. Add one in your notes panel and ask again. I’d rather say so than guess.`
          : `I don’t have a note about that. Try one of the questions below, or sign in to add your own notes. I’d rather say so than guess.`,
      }));
      return frag;
    }
    const top = data.hits[0];
    frag.push(quote(top));
    const second = data.hits[1];
    if (second && second.score >= top.score * 0.55) {
      const p = quote(second);
      p.textContent = 'Also related: ' + p.textContent.replace(/^(Your note|A demo note) says: /, '');
      frag.push(p);
    }
    const row = el('div', { class: 'cites' });
    for (const h of data.hits.slice(0, second && second.score >= top.score * 0.55 ? 2 : 1)) {
      const b = el('button', { class: 'cite', type: 'button', text: h.title, 'aria-label': 'Show note: ' + h.title });
      b.addEventListener('click', () => flashNote(h.id));
      row.append(b);
    }
    frag.push(row);
    return frag;
  }

  async function saveFromChat(rawText) {
    const cleaned = rawText.replace(/^(remember(\s+that)?|save(\s+this)?|add(\s+note)?|note)\s*:\s*/i, '').trim();
    if (cleaned.length < 3) {
      say('ai', el('p', { text: 'Write a few more words so I can save that to your notes about them.' }));
      return;
    }
    state.busy = true;
    $('resetChat').hidden = false;
    say('me', el('p', { text: rawText }));
    const dots = el('span', { class: 'typing', 'aria-label': 'Saving' }, el('i'), el('i'), el('i'));
    const bubble = say('ai', dots);
    try {
      const data = await api('/api/notes', 'POST', { body: cleaned, persona: state.persona });
      await loadNotes();
      const saved = data.note;
      const cat = CAT_LABELS[saved.category] || 'Note';
      const datePart = saved.event_date ? ` · Date: ${saved.event_date}` : '';
      const cite = el('button', { class: 'cite', type: 'button', text: saved.title });
      cite.addEventListener('click', () => flashNote('n-' + saved.id));
      bubble.replaceChildren(
        el('p', { text: `Saved to your notes about them (${cat}${datePart}).` }),
        el('div', { class: 'cites' }, cite)
      );
    } catch (e) {
      bubble.replaceChildren(el('p', { text: e.message }));
    } finally {
      state.busy = false;
      scrollDown();
    }
  }

  async function ask(question) {
    if (state.busy) return;
    if (signed() && (state.chatAction === 'save' || /^(remember(\s+that)?|save(\s+this)?|add(\s+note)?|note)\s*:/i.test(question))) {
      return saveFromChat(question);
    }
    state.busy = true;
    $('resetChat').hidden = false;
    say('me', el('p', { text: question }));
    const dots = el('span', { class: 'typing', 'aria-label': 'Thinking' }, el('i'), el('i'), el('i'));
    const bubble = say('ai', dots);
    const scope = !signed() ? 'starter' : $('includeDemo').checked ? 'both' : 'mine';
    try {
      const [data] = await Promise.all([
        api('/api/recall', 'POST', { q: question, persona: state.persona, scope }),
        new Promise((r) => setTimeout(r, reduce ? 0 : 600)),
      ]);
      bubble.replaceChildren(...answerFor(data));
    } catch (e) {
      bubble.replaceChildren(el('p', { text: e.message }));
    } finally {
      state.busy = false;
      scrollDown();
    }
  }

  // ---------- notes panel ----------
  function fmtDate(iso) {
    const d = new Date(iso);
    return isNaN(d) ? '' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function noteItem(n, mine) {
    const li = el('li', { class: 'note', 'data-note-id': n.id });
    const badge = mine && n.category ? el('span', { class: 'badge-cat', text: CAT_LABELS[n.category] || 'Note' }) : '';
    const dateBadge = mine && n.event_date ? el('span', { class: 'badge-cat', text: n.event_date }) : '';
    const titleEl = el('h3', {}, badge, dateBadge, n.title);
    li.append(el('div', {}, titleEl, el('p', { text: n.text })));
    if (mine) {
      const del = el('button', { class: 'pill danger', type: 'button', text: 'Delete', 'aria-label': 'Delete note: ' + n.title });
      del.addEventListener('click', async () => {
        try { await api('/api/notes/' + n.rawId, 'DELETE'); await loadNotes(); greetingIfIdle(); } catch (e) { $('noteMsg').textContent = e.message; }
      });
      li.append(del, el('p', { class: 'meta', text: 'Saved ' + fmtDate(n.created_at) + (n.tags.length ? ' · ' + n.tags.join(', ') : '') }));
    } else {
      li.append(el('p', { class: 'meta', text: n.source }));
    }
    return li;
  }

  function renderCalendar() {
    const card = $('calendarCard');
    if (!signed()) { card.hidden = true; return; }
    card.hidden = false;
    const y = state.calYear;
    const m = state.calMonth;
    const monthName = new Date(y, m, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    $('calMonth').textContent = monthName;

    const datedNotes = state.notes.filter((n) => n.event_date);
    const byDay = new Map();
    const monthEvents = [];
    for (const n of datedNotes) {
      const parts = n.event_date.split('-').map(Number);
      if (parts.length === 3 && parts[1] - 1 === m) {
        const day = parts[2];
        if (!byDay.has(day)) byDay.set(day, []);
        byDay.get(day).push(n);
        monthEvents.push(n);
      }
    }

    const grid = $('calGrid');
    grid.replaceChildren();
    for (const dow of ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']) {
      grid.append(el('span', { class: 'cal-dow', text: dow }));
    }
    const firstDow = new Date(y, m, 1).getDay();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const now = new Date();
    for (let i = 0; i < firstDow; i++) grid.append(el('span', {}));
    for (let d = 1; d <= daysInMonth; d++) {
      const evs = byDay.get(d) || [];
      const isToday = now.getFullYear() === y && now.getMonth() === m && now.getDate() === d;
      const cls = ['cal-day', evs.length ? 'has-ev' : '', isToday ? 'today' : ''].filter(Boolean).join(' ');
      const btn = el('button', { type: 'button', class: cls, text: String(d), title: evs.map((e) => e.title).join(', ') });
      if (evs.length) btn.addEventListener('click', () => flashNote(evs[0].id));
      grid.append(btn);
    }

    const list = $('calEvents');
    list.replaceChildren();
    if (!monthEvents.length) {
      list.append(el('li', { class: 'fine', text: 'No important dates in this month yet.' }));
    } else {
      monthEvents.sort((a, b) => a.event_date.localeCompare(b.event_date));
      for (const ev of monthEvents) {
        const li = el('li', {}, el('span', { text: ev.title }), el('strong', { text: ev.event_date.slice(5) }));
        li.addEventListener('click', () => flashNote(ev.id));
        list.append(li);
      }
    }
  }

  function greetingIfIdle() {
    if (!document.querySelector('#thread .bubble.me')) greeting();
  }

  async function loadNotes() {
    const list = $('notes');
    try {
      if (signed()) {
        const data = await api('/api/notes?persona=' + encodeURIComponent(state.persona));
        state.notes = data.notes.map((n) => ({
          id: 'n-' + n.id, rawId: n.id, title: n.title, text: n.body, tags: n.tags,
          category: n.category || 'little_thing', event_date: n.event_date || null, created_at: n.created_at,
        }));
        list.replaceChildren(...state.notes.map((n) => noteItem(n, true)));
        $('notesEmpty').hidden = state.notes.length > 0;
        $('notesEmpty').textContent = 'Nothing here yet. Add a date, preference, chat, or little thing you want to remember about them.';
        renderCalendar();
      } else {
        const data = await api('/api/demo-notes?persona=' + encodeURIComponent(state.persona));
        state.notes = data.notes;
        list.replaceChildren(...data.notes.map((n) => noteItem(n, false)));
        $('notesEmpty').hidden = true;
        renderCalendar();
      }
    } catch (e) {
      list.replaceChildren(el('li', { class: 'none', text: e.message }));
    }
  }

  // ---------- render ----------
  function render() {
    const picked = Boolean(state.persona) || signed();
    document.body.classList.toggle('no-persona', !picked);
    document.body.classList.remove('p-jason', 'p-lucia');
    if (picked && state.persona) document.body.classList.add('p-' + state.persona);
    $('choose').hidden = picked;
    $('room').hidden = !picked;
    $('switchBtn').hidden = !picked || signed();
    $('signInBtn').hidden = signed();
    $('signOutBtn').hidden = !signed();
    $('whoName').hidden = !signed();
    $('whoName').textContent = signed() ? state.user.username : '';
    if (!picked) return;

    const p = me() || state.personas.lucia;
    const other = state.personas[p.partner.toLowerCase()];
    $('switchBtn').textContent = 'Play as ' + other.name;
    $('roomTitle').textContent = signed() ? 'Your notes, about them' : `${p.name}: ask about ${p.partner}`;
    const orb = $('chatOrb');
    orb.textContent = signed() ? '♥' : p.partner[0];
    orb.style.setProperty('--c', signed() ? 'var(--rose)' : ORB_COLOR[p.partner.toLowerCase()]);
    $('chatSub').textContent = signed() ? 'Ask a question or save important dates, preferences & little things' : `Ask about ${p.partner}, as ${p.name}`;
    $('q').placeholder = signed()
      ? (state.chatAction === 'save' ? 'Save a date, preference, or little thing about them…' : 'Ask about them, or type "Remember: ..." to save…')
      : `Ask about ${p.partner}…`;

    const mode = $('modeBar');
    mode.classList.toggle('mine', signed());
    $('modeLabel').textContent = signed() ? 'Your notes, about them' : `Demo notes: what ${p.name} knows about ${p.partner}`;
    $('modeSub').textContent = signed()
      ? 'Keep track of birthdays, Discord/iMessage chats, voice memos, hobbies, and all the little things about your significant other.'
      : 'Written from public information. Sign in to switch to notes of your own.';
    $('modeSignIn').hidden = signed();
    $('includeWrap').hidden = !signed();
    $('chatModeRow').hidden = !signed();

    $('notesTitle').textContent = signed() ? 'Your notes, about them' : `Notes ${p.name} has about ${p.partner}`;
    $('notesSub').textContent = signed() ? 'Private to your account.' : 'Read-only demo notes. These are what the chat searches.';
    $('noteForm').hidden = !signed();
    $('ingestBox').hidden = !signed();
    $('noteBody').placeholder = 'E.g. Her birthday is October 14, or loves iced oat matcha…';
    $('account').hidden = !signed();
    if (!signed()) $('notesEmpty').hidden = true;

    const chips = $('promptChips');
    const soChips = [
      'When is their birthday or next important date?',
      'What are their favorite foods, drinks, or hobbies?',
      'What little things should I remember about them?',
    ];
    chips.replaceChildren(...(signed() ? soChips : p.prompts).map((t) => el('button', { class: 'chip', type: 'button', text: t })));
  }

  function showPersonaCards() {
    const wrap = $('personaCards');
    wrap.replaceChildren();
    for (const [key, p] of Object.entries(state.personas)) {
      const orb = el('div', { class: 'orb', 'aria-hidden': 'true', text: p.name[0] });
      orb.style.setProperty('--c', ORB_COLOR[key]);
      const card = el('button', { class: 'pcard', type: 'button', 'data-persona': key },
        orb, el('h2', { text: `I’m ${p.name}` }), el('p', { text: p.blurb }), el('span', { class: 'go', text: `Ask about ${p.partner}` }));
      card.style.setProperty('--c', ORB_COLOR[key]);
      wrap.append(card);
    }
  }

  async function enter(key) {
    try { await api('/api/persona', 'POST', { persona: key }); } catch { /* guests still work client-side */ }
    state.persona = key;
    render();
    await loadNotes();
    greeting();
    $('q').focus();
  }

  // ---------- auth ----------
  function setMode(mode) {
    state.mode = mode;
    const reg = mode === 'register';
    $('tabLogin').setAttribute('aria-selected', String(!reg));
    $('tabRegister').setAttribute('aria-selected', String(reg));
    $('authTitle').textContent = reg ? 'Create an account' : 'Sign in';
    $('authSubmit').textContent = reg ? 'Create account' : 'Sign in';
    $('userHint').hidden = !reg;
    $('passHint').hidden = !reg;
    $('authPass').autocomplete = reg ? 'new-password' : 'current-password';
    $('authPass').minLength = reg ? 10 : 8;
    $('authError').textContent = '';
  }

  function openAuth(mode = 'login') {
    setMode(mode);
    $('authForm').reset();
    $('authDialog').showModal();
    $('authUser').focus();
  }

  async function afterAuth(user) {
    state.user = user;
    if (!state.persona) state.persona = user.persona;
    else if (user.persona !== state.persona) { try { await api('/api/persona', 'POST', { persona: state.persona }); } catch { /* ignore */ } }
    $('authDialog').close();
    $('includeDemo').checked = false;
    render();
    await loadNotes();
    greeting();
  }

  // ---------- wiring ----------
  function wire() {
    $('personaCards').addEventListener('click', (e) => {
      const card = e.target.closest('[data-persona]');
      if (card) enter(card.dataset.persona);
    });
    $('switchBtn').addEventListener('click', () => {
      const next = me().partner.toLowerCase();
      enter(next);
    });
    $('promptChips').addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (chip && !chip.disabled) ask(chip.textContent);
    });
    $('askForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const q = $('q').value.trim();
      if (!q) return;
      $('q').value = '';
      ask(q);
    });
    $('resetChat').addEventListener('click', greeting);
    $('includeDemo').addEventListener('change', () => {
      say('ai', el('p', { text: $('includeDemo').checked ? 'I’ll search the demo notes as well as yours.' : 'Back to your notes only.' }));
    });
    $('signInBtn').addEventListener('click', () => openAuth('login'));
    $('modeSignIn').addEventListener('click', () => openAuth('register'));
    $('authCancel').addEventListener('click', () => $('authDialog').close());
    $('tabLogin').addEventListener('click', () => setMode('login'));
    $('tabRegister').addEventListener('click', () => setMode('register'));
    $('authForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      $('authError').textContent = '';
      $('authSubmit').disabled = true;
      try {
        const path = state.mode === 'register' ? '/api/register' : '/api/login';
        const data = await api(path, 'POST', { username: $('authUser').value, password: $('authPass').value });
        await afterAuth(data.user);
      } catch (err) {
        $('authError').textContent = err.message;
      } finally {
        $('authSubmit').disabled = false;
      }
    });
    $('signOutBtn').addEventListener('click', async () => {
      try { await api('/api/logout', 'POST'); } catch { /* ignore */ }
      state.user = null;
      render();
      await loadNotes();
      greeting();
    });
    $('noteForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = $('noteMsg');
      msg.textContent = '';
      try {
        await api('/api/notes', 'POST', {
          title: $('noteTitle').value, body: $('noteBody').value, tags: $('noteTags').value,
          category: $('noteCategory').value, event_date: $('noteDate').value || null, persona: state.persona,
        });
        $('noteForm').reset();
        msg.textContent = 'Saved. Ask about it in the chat.';
        await loadNotes();
        greetingIfIdle();
      } catch (err) { msg.textContent = err.message; }
    });
    $('ingestForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = $('ingestMsg');
      msg.textContent = 'Processing…';
      try {
        const res = await api('/api/ingest', 'POST', {
          source_type: $('ingestType').value, raw_text: $('ingestText').value, persona: state.persona,
        });
        $('ingestForm').reset();
        msg.textContent = `Imported ${res.count} note${res.count === 1 ? '' : 's'}.`;
        await loadNotes();
        greetingIfIdle();
      } catch (err) { msg.textContent = err.message; }
    });
    $('calPrev').addEventListener('click', () => {
      state.calMonth -= 1;
      if (state.calMonth < 0) { state.calMonth = 11; state.calYear -= 1; }
      renderCalendar();
    });
    $('calNext').addEventListener('click', () => {
      state.calMonth += 1;
      if (state.calMonth > 11) { state.calMonth = 0; state.calYear += 1; }
      renderCalendar();
    });
    $('modeAskBtn').addEventListener('click', () => {
      state.chatAction = 'ask';
      $('modeAskBtn').classList.add('active');
      $('modeSaveBtn').classList.remove('active');
      render();
    });
    $('modeSaveBtn').addEventListener('click', () => {
      state.chatAction = 'save';
      $('modeSaveBtn').classList.add('active');
      $('modeAskBtn').classList.remove('active');
      render();
    });
    $('deleteAccount').addEventListener('click', async () => {
      if (!window.confirm('Delete your account and every note? This cannot be undone.')) return;
      try {
        await api('/api/account', 'DELETE');
        state.user = null;
        render();
        await loadNotes();
        greeting();
      } catch (err) { $('noteMsg').textContent = err.message; }
    });
  }

  async function init() {
    wire();
    try {
      const data = await api('/api/me');
      state.personas = data.personas;
      state.user = data.user;
      state.persona = data.persona && data.personas[data.persona] ? data.persona : null;
    } catch (e) {
      $('personaCards').replaceChildren(el('p', { class: 'none', text: e.message }));
      return;
    }
    showPersonaCards();
    render();
    if (state.persona) { await loadNotes(); greeting(); }
  }

  init();
})();
