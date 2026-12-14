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

## Storage

Each script is a JSON file in `data/`. Back up that folder to keep your scripts.
