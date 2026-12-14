# Script Writer

A small web app for writing dialogue scripts between characters.

## Run

```bash
npm install
npm start
```

Then open http://localhost:3000. Use `PORT=4000 npm start` to pick a different port.

## How to use

1. Click **+ New script** and give it a title.
2. Add characters in the left panel. Click a name to rename it, or the colour dot to recolour it.
3. Pick who is speaking from the chips above the text box, type the line and press **Enter**.
   - **Shift+Enter** starts a new line within the same dialogue.
   - **Tab** / **Shift+Tab** cycles through speakers; **Alt+1–9** jumps to a speaker.
   - With "Switch speaker after each line" on, the next speaker is chosen for you, so a back-and-forth needs no clicks.
   - **Narration** is for scene directions that have no speaker.
4. Click any line to edit its text, or click the speaker name to change who says it. Hover a line to move it up or down, or delete it.
5. **Save** (or Ctrl/⌘+S). **Download .docx** saves first, then downloads a Word document in screenplay layout.

The home page lists every script, with buttons to download or delete each one.

## Novels

Click **+ New novel** to write prose instead of a script. Characters work the same way, and the composer has a **Story** option, selected by default, for narration, setting and background.

- Story text appears as book paragraphs. A blank line inside a story block starts a new paragraph.
- Dialogue appears in quotes, with an optional **dialogue tag**, e.g. *she whispered, looking away*. If you leave the tag empty, the export uses *said &lt;name&gt;*.
- The .docx export is laid out as a manuscript: serif font, indented and justified paragraphs, with dialogue written as `“It's coming tonight,” said Mara.`

## Autosave

Every 3 minutes, any unsaved changes are saved automatically. The toolbar shows "Auto-saved 14:03" when this happens. You can still save at any time with **Save** or Ctrl/⌘+S.

## Storage

Each script is a JSON file in `data/`. Back up that folder to keep your scripts.
