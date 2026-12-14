// ---------- small helpers ----------

const $ = (sel) => document.querySelector(sel);

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'style') Object.assign(node.style, value);
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value !== undefined && value !== null && value !== false) node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child == null) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2));

const PALETTE = ['#2f5bea', '#d1453b', '#1e9e6a', '#9b51e0', '#e08a00', '#0f8fa8', '#c2185b', '#5d6d7e'];
const NARRATION = '__narration__';

let toastTimer;
function toast(message) {
  const t = $('#toast');
  t.textContent = message;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2200);
}

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return res.status === 204 ? null : res.json();
}

function formatDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

// ---------- state ----------

const state = {
  script: null, // { id, title, characters: [], lines: [] }
  dirty: false,
  version: 0, // bumps on every edit, so a save knows if more edits arrived meanwhile
  speaker: null, // character id, or NARRATION
};

function setDirty(dirty, statusText) {
  state.dirty = dirty;
  if (dirty) state.version++;
  const status = $('#save-status');
  status.textContent = dirty ? 'Unsaved changes' : statusText ?? (state.script?.id ? 'Saved' : '');
  status.classList.toggle('dirty', dirty);
}

window.addEventListener('beforeunload', (e) => {
  if (state.dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
});

// ---------- routing ----------

let currentHash = location.hash || '#/';
let ignoreNextHashChange = false;

window.addEventListener('hashchange', () => {
  if (ignoreNextHashChange) {
    ignoreNextHashChange = false;
    return;
  }
  // Changes made since the last save (or autosave) would be lost.
  if (state.dirty && !confirm('You have unsaved changes. Leave without saving?')) {
    ignoreNextHashChange = true;
    location.hash = currentHash;
    return;
  }
  route();
});

function route() {
  currentHash = location.hash || '#/';
  state.dirty = false;
  const match = currentHash.match(/^#\/script\/([\w-]+)$/);
  if (currentHash === '#/new' || currentHash === '#/new/script') openEditor(null, 'script');
  else if (currentHash === '#/new/novel') openEditor(null, 'novel');
  else if (match) openEditor(match[1]);
  else showList();
}

function showView(id) {
  for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== id;
}

// ---------- list view ----------

async function showList() {
  showView('list-view');
  document.title = 'Script Writer';
  const list = $('#script-list');
  list.replaceChildren();
  let scripts = [];
  try {
    scripts = await api('GET', '/api/scripts');
  } catch (err) {
    toast(err.message);
  }
  $('#list-empty').hidden = scripts.length > 0;

  for (const s of scripts) {
    const cast = s.characterNames.length ? s.characterNames.join(', ') : 'No characters';
    list.append(
      el('li', { class: 'script-card' },
        el('span', { class: `badge ${s.type}` }, typeLabel(s.type)),
        el('a', { class: 'open', href: `#/script/${s.id}` },
          el('div', { class: 'title' }, s.title || `Untitled ${s.type}`),
          el('div', { class: 'meta' },
            `${s.lineCount} line${s.lineCount === 1 ? '' : 's'} · ${cast} · Edited ${formatDate(s.updatedAt)}`)
        ),
        el('a', { class: 'btn', href: `/api/scripts/${s.id}/docx`, title: 'Download .docx' }, '⬇ .docx'),
        el('button', {
          class: 'btn danger',
          title: `Delete ${s.type}`,
          onclick: async () => {
            if (!confirm(`Delete "${s.title}"? This cannot be undone.`)) return;
            await api('DELETE', `/api/scripts/${s.id}`);
            toast(`${typeLabel(s.type)} deleted`);
            showList();
          },
        }, 'Delete')
      )
    );
  }
}

// ---------- editor ----------

const isNovel = () => state.script?.type === 'novel';
const typeLabel = (type) => (type === 'novel' ? 'Novel' : 'Script');
const narrationLabel = () => (isNovel() ? 'Story' : 'Narration');

async function openEditor(id, newType = 'script') {
  if (id) {
    try {
      state.script = await api('GET', `/api/scripts/${id}`);
      state.script.type = state.script.type === 'novel' ? 'novel' : 'script';
    } catch (err) {
      toast(err.message);
      location.hash = '#/';
      return;
    }
  } else {
    state.script = { id: null, type: newType, title: '', characters: [], lines: [] };
  }
  showView('editor-view');
  const novel = isNovel();
  $('#editor-view').classList.toggle('novel', novel);
  const badge = $('#doc-type-badge');
  badge.textContent = typeLabel(state.script.type);
  badge.className = `badge ${state.script.type}`;
  $('#title-input').placeholder = novel ? 'Untitled novel' : 'Untitled script';
  $('#title-input').value = state.script.title;
  $('#lines-empty').textContent = novel
    ? 'Write the story below. Pick "Story" for prose and context, or pick a character to write their dialogue.'
    : 'Add characters on the left, then pick a speaker below and start writing.';
  document.title = `${state.script.title || `New ${typeLabel(state.script.type).toLowerCase()}`} – Script Writer`;

  // Continue with whoever should speak next; a novel starts with story text.
  const fallback = novel ? NARRATION : state.script.characters[0]?.id ?? null;
  const lastLine = state.script.lines[state.script.lines.length - 1];
  state.speaker = !lastLine || (novel && lastLine.type === 'narration') ? fallback : pickNextSpeaker() ?? fallback;

  setDirty(false);
  renderCharacters();
  renderLines();
  renderChips();

  if (!state.script.characters.length && !novel) $('#character-name-input').focus();
  else $('#composer-input').focus();
}

function characterById(id) {
  return state.script.characters.find((c) => c.id === id);
}

// ----- characters -----

function addCharacter(name) {
  name = name.trim();
  if (!name) return;
  if (state.script.characters.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
    toast(`"${name}" already exists`);
    return;
  }
  const color = PALETTE[state.script.characters.length % PALETTE.length];
  const character = { id: uid(), name, color };
  state.script.characters.push(character);
  if (!state.speaker || (state.speaker === NARRATION && !isNovel())) state.speaker = character.id;
  setDirty(true);
  renderCharacters();
  renderChips();
  renderLines();
}

function removeCharacter(character) {
  const used = state.script.lines.filter((l) => l.characterId === character.id).length;
  const message = used
    ? `${character.name} has ${used} line${used === 1 ? '' : 's'}. Delete the character and those lines?`
    : `Remove ${character.name}?`;
  if (!confirm(message)) return;
  state.script.characters = state.script.characters.filter((c) => c.id !== character.id);
  state.script.lines = state.script.lines.filter((l) => l.characterId !== character.id);
  if (state.speaker === character.id) state.speaker = state.script.characters[0]?.id ?? null;
  setDirty(true);
  renderCharacters();
  renderChips();
  renderLines();
}

function renderCharacters() {
  const list = $('#character-list');
  list.replaceChildren();
  state.script.characters.forEach((c) => {
    const count = state.script.lines.filter((l) => l.characterId === c.id).length;
    list.append(
      el('li', { class: 'character-item' },
        el('input', {
          type: 'color',
          value: c.color,
          title: 'Change colour',
          oninput: (e) => {
            c.color = e.target.value;
            setDirty(true);
            renderChips();
            renderLines();
          },
        }),
        el('input', {
          class: 'name',
          value: c.name,
          'aria-label': `Rename ${c.name}`,
          onchange: (e) => {
            const name = e.target.value.trim();
            if (!name) {
              e.target.value = c.name;
              return;
            }
            c.name = name;
            setDirty(true);
            renderChips();
            renderLines();
          },
          onkeydown: (e) => e.key === 'Enter' && e.target.blur(),
        }),
        el('span', { class: 'count', title: 'Lines' }, count || ''),
        el('button', { class: 'remove', title: `Remove ${c.name}`, onclick: () => removeCharacter(c) }, '×')
      )
    );
  });
}

$('#add-character-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#character-name-input');
  addCharacter(input.value);
  input.value = '';
  input.focus();
});

// ----- speaker chips -----

function speakerOptions() {
  const ids = state.script.characters.map((c) => c.id);
  return isNovel() ? [NARRATION, ...ids] : [...ids, NARRATION];
}

function renderChips() {
  const wrap = $('#speaker-chips');
  wrap.replaceChildren();
  const narrActive = state.speaker === NARRATION;
  const narrChip = el('button', {
    class: `chip${narrActive ? ' active' : ''}`,
    role: 'radio',
    'aria-checked': narrActive,
    style: narrActive ? { background: '#555', borderColor: '#555' } : {},
    title: isNovel() ? 'Story text: description, action, background' : 'Scene direction / narration (no speaker)',
    onclick: () => selectSpeaker(NARRATION),
  }, narrationLabel());
  if (isNovel()) wrap.append(narrChip);

  state.script.characters.forEach((c, i) => {
    const active = state.speaker === c.id;
    wrap.append(
      el('button', {
        class: `chip${active ? ' active' : ''}`,
        role: 'radio',
        'aria-checked': active,
        style: active ? { background: c.color, borderColor: c.color } : { borderColor: c.color },
        onclick: () => selectSpeaker(c.id),
      },
        active ? null : el('span', { class: 'dot', style: { background: c.color } }),
        c.name,
        i < 9 ? el('span', { class: 'num' }, i + 1) : null
      )
    );
  });
  if (!isNovel()) wrap.append(narrChip);

  const input = $('#composer-input');
  const speaker = characterById(state.speaker);
  input.placeholder = speaker
    ? `${speaker.name} says…`
    : state.speaker === NARRATION
      ? isNovel()
        ? 'Write the story: what happens, the setting, what characters think and feel…'
        : 'Describe the scene or action…'
      : 'Add a character first, or write narration…';

  // Novels: show the optional dialogue tag field while a character is selected.
  $('#tag-row').hidden = !(isNovel() && speaker);
  if (speaker) $('#tag-input').placeholder = `said ${speaker.name}`;
}

function selectSpeaker(id) {
  state.speaker = id;
  renderChips();
  $('#composer-input').focus();
}

// Who probably speaks next: the most recent speaker who isn't the last one.
function pickNextSpeaker() {
  const dialogue = state.script.lines.filter((l) => l.type === 'dialogue' && characterById(l.characterId));
  if (!dialogue.length) return null;
  const last = dialogue[dialogue.length - 1].characterId;
  for (let i = dialogue.length - 2; i >= 0; i--) {
    if (dialogue[i].characterId !== last) return dialogue[i].characterId;
  }
  const chars = state.script.characters;
  if (chars.length < 2) return last;
  const idx = chars.findIndex((c) => c.id === last);
  return chars[(idx + 1) % chars.length].id;
}

// ----- composer -----

function addLine() {
  const input = $('#composer-input');
  const text = input.value.trim();
  if (!text) return;
  if (!state.speaker) {
    toast('Add a character or choose Narration first');
    return;
  }
  const isNarration = state.speaker === NARRATION;
  state.script.lines.push({
    id: uid(),
    type: isNarration ? 'narration' : 'dialogue',
    characterId: isNarration ? null : state.speaker,
    text,
    tag: isNovel() && !isNarration ? $('#tag-input').value.trim() : '',
  });
  input.value = '';
  $('#tag-input').value = '';
  if (!isNarration && $('#auto-switch').checked) {
    state.speaker = pickNextSpeaker() ?? state.speaker;
  }
  setDirty(true);
  renderLines();
  renderChips();
  renderCharacters();
  const lines = $('#lines');
  lines.scrollTop = lines.scrollHeight;
  input.focus();
}

$('#add-line-btn').addEventListener('click', addLine);

$('#tag-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing) {
    e.preventDefault();
    addLine();
  }
});

$('#composer-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    addLine();
  } else if (e.key === 'Tab') {
    e.preventDefault();
    const opts = speakerOptions();
    const idx = opts.indexOf(state.speaker);
    const next = (idx + (e.shiftKey ? -1 : 1) + opts.length) % opts.length;
    selectSpeaker(opts[next]);
  }
});

// Alt+1..9 picks a speaker from anywhere in the editor (uses e.code so it works on Mac too).
document.addEventListener('keydown', (e) => {
  if ($('#editor-view').hidden) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    save();
    return;
  }
  const m = e.altKey && e.code.match(/^Digit([1-9])$/);
  if (m) {
    const c = state.script.characters[Number(m[1]) - 1];
    if (c) {
      e.preventDefault();
      selectSpeaker(c.id);
    }
  }
});

// ----- lines -----

function renderLines() {
  const container = $('#lines');
  container.replaceChildren();
  $('#lines-empty').hidden = state.script.lines.length > 0;

  state.script.lines.forEach((line, index) => {
    const character = characterById(line.characterId);
    const isNarration = line.type === 'narration';

    const text = el('div', {
      class: 'text',
      contenteditable: 'plaintext-only',
      spellcheck: 'true',
      oninput: (e) => {
        line.text = e.target.innerText;
        setDirty(true);
      },
      onblur: (e) => {
        if (!e.target.innerText.trim() && confirm('This line is empty. Delete it?')) {
          removeLine(index);
        }
      },
    }, line.text);

    const speakerBtn = el('button', {
      class: 'speaker',
      style: { color: isNarration ? '#777' : character?.color },
      title: 'Change speaker',
      onclick: (e) => openSpeakerMenu(e.currentTarget, line),
    }, isNarration ? narrationLabel() : character?.name ?? 'Unknown');

    // In a novel, dialogue reads as a quote followed by its tag ("said Alice").
    let body = text;
    if (isNovel() && !isNarration) {
      text.classList.add('quote');
      body = el('div', { class: 'dialogue-body' },
        text,
        el('input', {
          class: 'tag',
          value: line.tag || '',
          placeholder: `said ${character?.name ?? 'someone'}`,
          'aria-label': 'Dialogue tag',
          oninput: (e) => {
            line.tag = e.target.value;
            setDirty(true);
          },
          onkeydown: (e) => e.key === 'Enter' && e.target.blur(),
        })
      );
    }

    container.append(
      el('div', {
        class: `line ${isNarration ? 'narration' : 'dialogue'}`,
        style: isNarration ? {} : { borderLeftColor: character?.color },
      },
        speakerBtn,
        body,
        el('div', { class: 'actions' },
          el('button', { title: 'Move up', disabled: index === 0, onclick: () => moveLine(index, -1) }, '↑'),
          el('button', { title: 'Move down', disabled: index === state.script.lines.length - 1, onclick: () => moveLine(index, 1) }, '↓'),
          el('button', { class: 'del', title: 'Delete line', onclick: () => removeLine(index) }, '✕')
        )
      )
    );
  });
}

function moveLine(index, delta) {
  const lines = state.script.lines;
  const target = index + delta;
  if (target < 0 || target >= lines.length) return;
  [lines[index], lines[target]] = [lines[target], lines[index]];
  setDirty(true);
  renderLines();
}

function removeLine(index) {
  state.script.lines.splice(index, 1);
  setDirty(true);
  renderLines();
  renderCharacters();
}

let openMenu = null;
function closeSpeakerMenu() {
  openMenu?.remove();
  openMenu = null;
}
document.addEventListener('click', (e) => {
  if (openMenu && !openMenu.contains(e.target) && !e.target.classList.contains('speaker')) closeSpeakerMenu();
});

function openSpeakerMenu(anchor, line) {
  closeSpeakerMenu();
  const choose = (characterId) => {
    line.type = characterId ? 'dialogue' : 'narration';
    line.characterId = characterId;
    closeSpeakerMenu();
    setDirty(true);
    renderLines();
    renderCharacters();
  };
  const menu = el('div', { class: 'speaker-menu' },
    state.script.characters.map((c) =>
      el('button', { onclick: () => choose(c.id) }, el('span', { class: 'dot', style: { background: c.color } }), c.name)
    ),
    el('button', { onclick: () => choose(null) }, el('span', { class: 'dot', style: { background: '#999' } }), narrationLabel())
  );
  const rect = anchor.getBoundingClientRect();
  menu.style.top = `${rect.bottom + window.scrollY + 4}px`;
  menu.style.left = `${rect.left + window.scrollX}px`;
  document.body.append(menu);
  openMenu = menu;
}

// ----- title, save, download -----

$('#title-input').addEventListener('input', (e) => {
  state.script.title = e.target.value;
  setDirty(true);
});

let saving = null; // the in-flight save, so saves never overlap

async function save({ auto = false } = {}) {
  if (saving) await saving;
  saving = doSave(auto);
  try {
    return await saving;
  } finally {
    saving = null;
  }
}

async function doSave(auto) {
  const script = state.script;
  if (!script) return false;
  const versionAtStart = state.version;
  const payload = {
    type: script.type,
    title: script.title.trim() || `Untitled ${script.type}`,
    characters: script.characters,
    lines: script.lines.filter((l) => l.text.trim()),
  };
  const btn = $('#save-btn');
  btn.disabled = true;
  try {
    const saved = script.id
      ? await api('PUT', `/api/scripts/${script.id}`, payload)
      : await api('POST', '/api/scripts', payload);
    // The user may have left this document while the request was running.
    if (state.script !== script) return true;
    if (!script.id) {
      script.id = saved.id;
      currentHash = `#/script/${saved.id}`;
      history.replaceState(null, '', currentHash);
    }
    script.updatedAt = saved.updatedAt;
    document.title = `${saved.title} – Script Writer`;
    // Leave the page as it is (no re-render) so autosave never interrupts typing.
    if (state.version === versionAtStart) {
      const time = new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
      setDirty(false, auto ? `Auto-saved ${time}` : `Saved ${time}`);
    }
    if (!auto) toast(`${typeLabel(script.type)} saved`);
    return true;
  } catch (err) {
    toast(`${auto ? 'Auto-save' : 'Save'} failed: ${err.message}`);
    return false;
  } finally {
    btn.disabled = false;
  }
}

$('#save-btn').addEventListener('click', () => save());

// ----- autosave every 3 minutes -----

const AUTOSAVE_MS = 3 * 60 * 1000;

setInterval(() => {
  const s = state.script;
  if ($('#editor-view').hidden || !state.dirty || !s) return;
  // Don't create a file for a brand-new document that has nothing in it yet.
  if (!s.id && !s.title.trim() && !s.characters.length && !s.lines.length) return;
  save({ auto: true });
}, AUTOSAVE_MS);

$('#download-btn').addEventListener('click', async () => {
  if ((state.dirty || !state.script.id) && !(await save())) return;
  window.location.href = `/api/scripts/${state.script.id}/docx`;
});

// ---------- start ----------
route();
