(() => {
  const $ = (id) => document.getElementById(id);
  const state = { personas: {}, persona: null, user: null, mode: 'login', notes: [], busy: false };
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
        ? `Hi ${p.name}. I have ${n} of your notes about ${partner()}. Ask me anything.`
        : `Hi ${p.name}. Your notebook about ${partner()} is empty. Add a note in the notes panel, then ask me about it.`;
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

  async function ask(question) {
    if (state.busy) return;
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
    li.append(el('div', {}, el('h3', { text: n.title }), el('p', { text: n.text })));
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

  function greetingIfIdle() {
    if (!document.querySelector('#thread .bubble.me')) greeting();
  }

  async function loadNotes() {
    const list = $('notes');
    try {
      if (signed()) {
        const data = await api('/api/notes?persona=' + encodeURIComponent(state.persona));
        state.notes = data.notes.map((n) => ({ id: 'n-' + n.id, rawId: n.id, title: n.title, text: n.body, tags: n.tags, created_at: n.created_at }));
        list.replaceChildren(...state.notes.map((n) => noteItem(n, true)));
        $('notesEmpty').hidden = state.notes.length > 0;
        $('notesEmpty').textContent = `Nothing here yet. Add the first thing you know about ${partner()}.`;
      } else {
        const data = await api('/api/demo-notes?persona=' + encodeURIComponent(state.persona));
        state.notes = data.notes;
        list.replaceChildren(...data.notes.map((n) => noteItem(n, false)));
        $('notesEmpty').hidden = true;
      }
    } catch (e) {
      list.replaceChildren(el('li', { class: 'none', text: e.message }));
    }
  }

  // ---------- render ----------
  function render() {
    const picked = Boolean(state.persona);
    document.body.classList.toggle('no-persona', !picked);
    document.body.classList.remove('p-jason', 'p-lucia');
    if (picked) document.body.classList.add('p-' + state.persona);
    $('choose').hidden = picked;
    $('room').hidden = !picked;
    $('switchBtn').hidden = !picked;
    $('signInBtn').hidden = signed();
    $('signOutBtn').hidden = !signed();
    $('whoName').hidden = !signed();
    $('whoName').textContent = signed() ? state.user.username : '';
    if (!picked) return;

    const p = me();
    const other = state.personas[p.partner.toLowerCase()];
    $('switchBtn').textContent = 'Play as ' + other.name;
    $('roomTitle').textContent = `${p.name}: ask about ${p.partner}`;
    const orb = $('chatOrb');
    orb.textContent = p.partner[0];
    orb.style.setProperty('--c', ORB_COLOR[p.partner.toLowerCase()]);
    $('chatSub').textContent = `Ask about ${p.partner}, as ${p.name}`;
    $('q').placeholder = `Ask about ${p.partner}…`;

    const mode = $('modeBar');
    mode.classList.toggle('mine', signed());
    $('modeLabel').textContent = signed() ? `Your notes, about ${p.partner}` : `Demo notes: what ${p.name} knows about ${p.partner}`;
    $('modeSub').textContent = signed()
      ? 'Everything here is something you wrote. Add notes in your notes panel and ask for them back.'
      : 'Written from public information. Sign in to switch to notes of your own.';
    $('modeSignIn').hidden = signed();
    $('includeWrap').hidden = !signed();

    $('notesTitle').textContent = signed() ? `Your notes about ${p.partner}` : `Notes ${p.name} has about ${p.partner}`;
    $('notesSub').textContent = signed() ? 'Only you can see these.' : 'Read-only demo notes. These are what the chat searches.';
    $('noteForm').hidden = !signed();
    $('noteBody').placeholder = `${p.partner} wants to ...`;
    $('account').hidden = !signed();
    if (!signed()) $('notesEmpty').hidden = true;

    const chips = $('promptChips');
    chips.replaceChildren(...p.prompts.map((t) => el('button', { class: 'chip', type: 'button', text: t })));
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
          title: $('noteTitle').value, body: $('noteBody').value, tags: $('noteTags').value, persona: state.persona,
        });
        $('noteForm').reset();
        msg.textContent = 'Saved. Ask about it in the chat.';
        await loadNotes();
        greetingIfIdle();
      } catch (err) { msg.textContent = err.message; }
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
