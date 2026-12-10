(() => {
  const $ = (id) => document.getElementById(id);
  const state = { personas: {}, persona: null, user: null, mode: 'login' };
  const ORB_COLOR = { jason: 'var(--violet)', lucia: 'var(--rose)' };

  async function api(path, method = 'GET', body) {
    const opts = { method, headers: {}, credentials: 'same-origin' };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    } else if (method !== 'GET') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = '{}';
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

  // ---------- views ----------
  function render() {
    const picked = Boolean(state.persona);
    document.body.classList.toggle('no-persona', !picked);
    document.body.classList.remove('p-jason', 'p-lucia');
    if (picked) document.body.classList.add('p-' + state.persona);
    $('choose').hidden = picked;
    $('room').hidden = !picked;
    $('switchBtn').hidden = !picked;
    $('signInBtn').hidden = Boolean(state.user);
    $('signOutBtn').hidden = !state.user;
    $('whoName').hidden = !state.user;
    $('whoName').textContent = state.user ? state.user.username : '';

    if (picked) {
      const p = state.personas[state.persona];
      $('roomTitle').textContent = p.name + '’s memory';
      $('roomBlurb').textContent = p.blurb;
      const orb = $('roomOrb');
      orb.textContent = p.name[0];
      orb.style.setProperty('--c', ORB_COLOR[state.persona]);
      $('q').placeholder = 'Try “' + p.prompts[0] + '”';
      const chips = $('promptChips');
      chips.replaceChildren(...p.prompts.map((t) => el('button', { class: 'chip', type: 'button', text: t })));
    }

    const signed = Boolean(state.user);
    for (const r of document.querySelectorAll('#scope input[value=mine], #scope input[value=both]')) r.disabled = !signed;
    if (!signed) document.querySelector('#scope input[value=starter]').checked = true;
    $('scopeHint').hidden = signed;
    $('nbGuest').hidden = signed;
    $('nbUser').hidden = !signed;
  }

  function showPersonaCards() {
    const wrap = $('personaCards');
    wrap.replaceChildren();
    for (const [key, p] of Object.entries(state.personas)) {
      const orb = el('div', { class: 'orb', 'aria-hidden': 'true', text: p.name[0] });
      orb.style.setProperty('--c', ORB_COLOR[key]);
      const card = el('button', { class: 'pcard', type: 'button', 'data-persona': key },
        orb, el('h2', { text: p.name }), el('p', { text: p.blurb }), el('span', { class: 'go', text: 'Open ' + p.name + '’s memory' }));
      card.style.setProperty('--c', ORB_COLOR[key]);
      wrap.append(card);
    }
  }

  async function choosePersona(key) {
    try { await api('/api/persona', 'POST', { persona: key }); } catch (e) { /* guests still work client-side */ }
    state.persona = key;
    $('results').replaceChildren();
    render();
    if (state.user) loadNotes();
    $('q').focus();
  }

  // ---------- recall ----------
  function highlight(text, matched) {
    const frag = document.createDocumentFragment();
    if (!matched.length) { frag.append(text); return frag; }
    const stems = matched.filter((m) => m.length > 2);
    for (const part of text.split(/(\b[\w']+\b)/)) {
      const low = part.toLowerCase();
      if (/\w/.test(part) && stems.some((s) => low.startsWith(s))) frag.append(el('mark', { text: part }));
      else frag.append(part);
    }
    return frag;
  }

  function renderHits(data, question) {
    const box = $('results');
    box.replaceChildren();
    if (!data.hits.length) {
      const msg = el('p', { class: 'none' });
      msg.append(el('strong', { text: 'Nothing in this memory matches that yet.' }),
        document.createTextNode(state.user
          ? ' Add a note below about it, then ask again.'
          : ' Try different words, or sign in to add your own notes.'));
      box.append(msg);
      return;
    }
    data.hits.forEach((h, i) => {
      const card = el('article', { class: 'hit' + (h.kind === 'mine' ? ' mine' : '') });
      if (i === 0) card.append(el('p', { class: 'best', text: 'Closest memory' }));
      card.append(el('h3', { text: h.title }));
      const p = el('p');
      p.append(highlight(h.text, h.matched));
      card.append(p, el('span', { class: 'src', text: h.source }));
      box.append(card);
    });
    box.setAttribute('aria-label', 'Memories matching ' + question);
  }

  async function recall(question) {
    const scope = document.querySelector('#scope input:checked').value;
    $('results').replaceChildren(el('p', { class: 'none', text: 'Looking…' }));
    try {
      const data = await api('/api/recall', 'POST', { q: question, persona: state.persona, scope });
      renderHits(data, question);
    } catch (e) {
      $('results').replaceChildren(el('p', { class: 'none', text: e.message }));
    }
  }

  // ---------- notes ----------
  function fmtDate(iso) {
    const d = new Date(iso);
    return isNaN(d) ? '' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  async function loadNotes() {
    if (!state.user || !state.persona) return;
    try {
      const data = await api('/api/notes?persona=' + encodeURIComponent(state.persona));
      const list = $('notes');
      list.replaceChildren(...data.notes.map(noteItem));
      $('notesEmpty').hidden = data.notes.length > 0;
    } catch (e) { $('noteMsg').textContent = e.message; }
  }

  function noteItem(n) {
    const del = el('button', { class: 'pill del danger', type: 'button', text: 'Delete', 'aria-label': 'Delete note: ' + n.title });
    del.addEventListener('click', async () => {
      try { await api('/api/notes/' + n.id, 'DELETE'); loadNotes(); } catch (e) { $('noteMsg').textContent = e.message; }
    });
    const tags = n.tags.length ? ' · ' + n.tags.join(', ') : '';
    return el('li', { class: 'note' },
      el('div', {}, el('h3', { text: n.title }), el('p', { text: n.body })),
      del,
      el('p', { class: 'meta', text: 'Saved ' + fmtDate(n.created_at) + tags }));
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
    if (state.persona && user.persona !== state.persona) {
      try { await api('/api/persona', 'POST', { persona: state.persona }); } catch { /* ignore */ }
    } else if (!state.persona) {
      state.persona = user.persona;
    }
    $('authDialog').close();
    render();
    loadNotes();
    $('results').replaceChildren();
  }

  // ---------- wiring ----------
  function wire() {
    $('personaCards').addEventListener('click', (e) => {
      const card = e.target.closest('[data-persona]');
      if (card) choosePersona(card.dataset.persona);
    });
    $('switchBtn').addEventListener('click', () => {
      state.persona = null;
      $('results').replaceChildren();
      render();
      window.scrollTo({ top: 0 });
    });
    $('promptChips').addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (!chip) return;
      $('q').value = chip.textContent;
      recall(chip.textContent);
    });
    $('askForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const q = $('q').value.trim();
      if (q) recall(q);
    });
    $('signInBtn').addEventListener('click', () => openAuth('login'));
    $('nbSignIn').addEventListener('click', () => openAuth('register'));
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
      $('notes').replaceChildren();
      $('results').replaceChildren();
      render();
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
        msg.textContent = 'Saved. Ask about it above.';
        loadNotes();
      } catch (err) { msg.textContent = err.message; }
    });
    $('deleteAccount').addEventListener('click', async () => {
      if (!window.confirm('Delete your account and every note? This cannot be undone.')) return;
      try {
        await api('/api/account', 'DELETE');
        state.user = null;
        $('notes').replaceChildren();
        render();
      } catch (err) { $('noteMsg').textContent = err.message; }
    });
  }

  async function init() {
    wire();
    try {
      const me = await api('/api/me');
      state.personas = me.personas;
      state.user = me.user;
      state.persona = me.persona && me.personas[me.persona] ? me.persona : null;
    } catch (e) {
      $('personaCards').replaceChildren(el('p', { class: 'none', text: e.message }));
      return;
    }
    showPersonaCards();
    render();
    if (state.user) loadNotes();
  }

  init();
})();
