const express = require('express');
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const {
  Document,
  Packer,
  Paragraph,
  TextRun,
  AlignmentType,
  HeadingLevel,
} = require('docx');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const ID_PATTERN = /^[a-f0-9-]{36}$/;

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------- storage helpers ----------

function fileFor(id) {
  if (!ID_PATTERN.test(id)) return null;
  return path.join(DATA_DIR, `${id}.json`);
}

async function readScript(id) {
  const file = fileFor(id);
  if (!file) return null;
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

async function writeScript(script) {
  const file = fileFor(script.id);
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(script, null, 2));
  await fs.rename(tmp, file); // atomic replace so a crash never leaves half a file
}

// Keep only the fields we expect, so the stored files stay clean.
function sanitize(body) {
  const characters = Array.isArray(body.characters) ? body.characters : [];
  const lines = Array.isArray(body.lines) ? body.lines : [];
  const type = body.type === 'novel' ? 'novel' : 'script';
  return {
    type,
    title: String(body.title || (type === 'novel' ? 'Untitled novel' : 'Untitled script')).slice(0, 200),
    characters: characters.map((c) => ({
      id: String(c.id),
      name: String(c.name || '').slice(0, 100),
      color: String(c.color || '#555555').slice(0, 20),
    })),
    lines: lines.map((l) => ({
      id: String(l.id),
      type: l.type === 'narration' ? 'narration' : 'dialogue',
      characterId: l.characterId ? String(l.characterId) : null,
      text: String(l.text || ''),
      // Novel dialogue only: optional attribution such as "she whispered".
      tag: l.tag ? String(l.tag).slice(0, 300) : '',
    })),
  };
}

// ---------- API ----------

app.get('/api/scripts', async (req, res, next) => {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const files = (await fs.readdir(DATA_DIR)).filter((f) => f.endsWith('.json'));
    const scripts = [];
    for (const f of files) {
      try {
        const s = JSON.parse(await fs.readFile(path.join(DATA_DIR, f), 'utf8'));
        scripts.push({
          id: s.id,
          type: s.type === 'novel' ? 'novel' : 'script',
          title: s.title,
          characterNames: s.characters.map((c) => c.name),
          lineCount: s.lines.length,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
        });
      } catch {
        // skip unreadable files rather than failing the whole list
      }
    }
    scripts.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    res.json(scripts);
  } catch (err) {
    next(err);
  }
});

app.get('/api/scripts/:id', async (req, res, next) => {
  try {
    const script = await readScript(req.params.id);
    if (!script) return res.status(404).json({ error: 'Script not found' });
    res.json(script);
  } catch (err) {
    next(err);
  }
});

app.post('/api/scripts', async (req, res, next) => {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const now = new Date().toISOString();
    const script = { id: crypto.randomUUID(), ...sanitize(req.body), createdAt: now, updatedAt: now };
    await writeScript(script);
    res.status(201).json(script);
  } catch (err) {
    next(err);
  }
});

app.put('/api/scripts/:id', async (req, res, next) => {
  try {
    const existing = await readScript(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Script not found' });
    const clean = sanitize(req.body);
    const script = {
      ...existing,
      ...clean,
      type: existing.type || clean.type, // a document's type never changes after creation
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };
    await writeScript(script);
    res.json(script);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/scripts/:id', async (req, res, next) => {
  try {
    const file = fileFor(req.params.id);
    if (!file) return res.status(404).json({ error: 'Script not found' });
    await fs.unlink(file).catch((err) => {
      if (err.code !== 'ENOENT') throw err;
    });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

// ---------- DOCX export ----------

function textRuns(text, opts = {}) {
  // Preserve line breaks the writer typed inside a single dialogue.
  return String(text)
    .split('\n')
    .map((part, i) => new TextRun({ text: part, break: i > 0 ? 1 : 0, ...opts }));
}

// Turn a dialogue line into novel prose, e.g. “I know,” said Alice.
// With no tag we write "said <Name>"; the writer can type their own tag instead.
function novelDialogue(text, tag, name) {
  let quote = String(text).trim();
  let attribution = String(tag || '').trim() || `said ${name}`;
  if (/[.]$/.test(quote)) quote = `${quote.slice(0, -1)},`;
  else if (!/[,!?…—-]$/.test(quote)) quote = `${quote},`;
  if (!/[.!?…]$/.test(attribution)) attribution += '.';
  return `“${quote}” ${attribution}`;
}

function buildNovelDocx(script) {
  const byId = new Map(script.characters.map((c) => [c.id, c]));
  const children = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      spacing: { after: 480 },
      children: [new TextRun({ text: script.title })],
    }),
  ];

  const paragraph = (text) =>
    new Paragraph({
      indent: { firstLine: 567 }, // ~1cm first-line indent, book style
      spacing: { line: 360, after: 120 },
      alignment: AlignmentType.JUSTIFIED,
      children: [new TextRun(text)],
    });

  for (const line of script.lines) {
    if (line.type === 'narration') {
      // Blank lines in a story block start new paragraphs.
      for (const para of String(line.text).split(/\n+/)) {
        if (para.trim()) children.push(paragraph(para.trim()));
      }
    } else {
      const name = byId.get(line.characterId)?.name || 'someone';
      children.push(paragraph(novelDialogue(line.text.replace(/\s*\n\s*/g, ' '), line.tag, name)));
    }
  }

  return new Document({
    creator: 'Script Writer',
    title: script.title,
    styles: {
      default: { document: { run: { font: 'Georgia', size: 24 } } },
    },
    sections: [{ children }],
  });
}

function buildDocx(script) {
  if (script.type === 'novel') return buildNovelDocx(script);
  const byId = new Map(script.characters.map((c) => [c.id, c]));
  const children = [];

  children.push(
    new Paragraph({
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: script.title })],
    })
  );

  if (script.characters.length) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 240 },
        children: [new TextRun('Characters')],
      })
    );
    for (const c of script.characters) {
      children.push(new Paragraph({ bullet: { level: 0 }, children: [new TextRun(c.name)] }));
    }
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 360, after: 120 },
        children: [new TextRun('Script')],
      })
    );
  }

  for (const line of script.lines) {
    if (line.type === 'narration') {
      children.push(
        new Paragraph({
          spacing: { before: 120, after: 120 },
          children: textRuns(line.text, { italics: true }),
        })
      );
      continue;
    }
    const character = byId.get(line.characterId);
    const name = character ? character.name : 'UNKNOWN';
    // Screenplay-style: speaker name centred in caps, dialogue indented beneath.
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 240 },
        keepNext: true,
        children: [new TextRun({ text: name.toUpperCase(), bold: true })],
      })
    );
    children.push(
      new Paragraph({
        indent: { left: 1440, right: 1440 },
        children: textRuns(line.text),
      })
    );
  }

  return new Document({
    creator: 'Script Writer',
    title: script.title,
    styles: {
      default: { document: { run: { font: 'Courier New', size: 24 } } },
    },
    sections: [{ children }],
  });
}

app.get('/api/scripts/:id/docx', async (req, res, next) => {
  try {
    const script = await readScript(req.params.id);
    if (!script) return res.status(404).json({ error: 'Script not found' });
    const buffer = await Packer.toBuffer(buildDocx(script));
    const safeName = (script.title || 'script').replace(/[^\p{L}\p{N}\- ]+/gu, '').trim() || 'script';
    const asciiName = safeName.normalize('NFD').replace(/[^\x20-\x7e]/g, '').trim() || 'script';
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${asciiName}.docx"; filename*=UTF-8''${encodeURIComponent(safeName)}.docx`
    );
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
});

app.listen(PORT, () => {
  console.log(`Script Writer running at http://localhost:${PORT}`);
});
