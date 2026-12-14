<p align="center">
  <img src="src-tauri/icons/quire-notes.svg" width="96" alt="Quire Notes logo">
</p>

<h1 align="center">Quire Notes</h1>

<p align="center"><b>A writing app for researchers.</b> Notes, papers, citations and the final document in one place,<br>saved as plain Markdown files in your own folder.</p>

<p align="center">
  <a href="../../releases">Download</a> ·
  <a href="#features">Features</a> ·
  <a href="#build-from-source">Build from source</a>
</p>

<p align="center">
  <img src="docs/screenshots/editor.png" alt="Quire Notes showing a thesis chapter in Page view, with citations, a numbered equation and a diagram">
</p>

---

Writing a thesis or a paper usually means juggling a word processor, a reference manager, a PDF reader and a folder of notes. Quire Notes puts them in one app. You search for papers, read and highlight the PDFs, take notes that link to each other, and write the document with citations, equations, figures and cross-references. Then you send it to your supervisor as a Word file, comments and tracked changes included.

Write without distractions in **Flow** view, or see the document paginated, exactly as it will print, in **Page** view.

There is no account and no server: your work is a folder of `.md` files that stays on your computer.

> **Status: early preview.** Quire Notes works and is used daily, but it is young. Keep a copy of anything important, and please [report what breaks](../../issues).

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/papers.png" alt="Searching OpenAlex for papers from the citation dialog"><br><sub><b>Find papers</b> in OpenAlex and add them to your bibliography in one click.</sub></td>
    <td width="50%"><img src="docs/screenshots/equation.png" alt="The equation editor with live preview and a symbol palette"><br><sub><b>Equations</b> with live preview, a symbol palette, and Word export as editable equations.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/figures.png" alt="Numbered figure and table captions, footnotes and an automatic bibliography"><br><sub><b>Captions and cross-references</b> that renumber themselves, footnotes and an automatic bibliography.</sub></td>
    <td width="50%"><img src="docs/screenshots/editor-dark.png" alt="Quire Notes in dark mode"><br><sub><b>Dark mode</b>, and an interface in English, Catalan or Spanish.</sub></td>
  </tr>
</table>

## Features

- **Real pages.** Margins, headers and footers, page numbers, covers, newspaper-style columns, and tables that split cleanly across pages. The PDF matches what you see.
- **Word in and out.** Open .docx files (colours, table styles, page setup and headers are kept) and export to .docx with the same layout.
- **Academic writing.** Citations and bibliography (APA, Chicago, numeric, Vancouver), import from Zotero (desktop app with the local API on), BibTeX or DOI, footnotes, and a table of contents with page numbers.
- **Find papers.** Search OpenAlex's open catalogue of scholarly works from the citation dialog, add a paper to your bibliography in one click, and download its open-access PDF into the library to read and highlight.
- **Equations.** LaTeX equations (`$…$` and `$$…$$`), numbered with cross-references, a symbol palette for those who don't know LaTeX, and "describe it in words" with your AI key. They go to Word as real, editable Word equations.
- **Covers and templates.** Shapes (rectangles, circles, triangles, waves, lines…) with text inside, and ready-made templates: thesis, report, CV, letter and creative cover.
- **AI image editing** with a Gemini or OpenAI key: remove the background, change colours, restyle.
- **Images like in Word.** Inline, with text wrapping, or free on the page: in front of or behind the text, with transparency and rotation.
- **Presentations.** Slides with layouts, themes, speaker notes and a fullscreen present mode. Export to PowerPoint (.pptx) and PDF, and open .pptx files.
- **AI with your own key.** Claude, ChatGPT or Gemini: language-aware proofreading, translation, writing help and design proposals.
- **Knowledge network.** `[[links]]` between documents, backlinks, a library graph and typed properties.
- **Version history and comments** for every document, and a Word review round trip: comments and tracked changes from a reviewer's .docx come in, can be accepted or rejected, and go back to Word.
- **Figures, tables and diagrams.** Numbered captions with cross-references that renumber themselves, lists of figures and tables, and diagrams written as text (flowcharts, UML, ER, Gantt) with Mermaid.
- **Charts from data.** Bar, horizontal bar, line, pie and donut charts. Type the numbers in a grid, paste a table from Excel or Google Sheets, or turn a table already in the document into a chart. They print as vector graphics and go to Word as images.
- **PDF editing.** Open any PDF, then highlight, underline or strike out text, type on the page, draw freehand and sign. Save an annotated copy, which leaves the original untouched, or turn the PDF into an editable document.
- **Journal and tags.** A daily note per day with a month calendar (⌘⇧D opens today's), checkable task lists, and a tags panel that collects `tags:` and inline `#tags` across the library, with rename and remove everywhere at once.
- **Google Drive.** Sync a library folder, and open your own or shared Drive files (with your own Google credentials).
- **Fonts.** 23 built-in fonts that work offline (including metric equivalents of Times New Roman, Arial, Calibri and Cambria, so Word documents keep their page count), plus any Google Fonts family, downloaded once into the library.
- **PDF reader.** Read PDFs from your library, highlight passages and copy them as quotes; highlights are saved to a Markdown note next to the PDF.
- **Everything in view.** A tabbed toolbar above the document (Home, Insert, References, Review, Design) and a full macOS menu bar, with the system's command search in Help.
- **Interface in Catalan, Spanish or English.**
- **Plain files.** Every document is a `.md` file in a folder you choose. Open them with any editor; they work in Obsidian too.

## Install

Download the latest version from the [Releases page](../../releases):

- **macOS:** the `.dmg` for your Mac (`aarch64` for Apple Silicon, `x64` for Intel). The app is not notarized by Apple yet, so the first time, **right-click the app and choose Open**. If macOS still says it is damaged, run `xattr -dr com.apple.quarantine "/Applications/Quire Notes.app"` in Terminal.
- **Windows:** the `.msi` or `-setup.exe`. Windows SmartScreen may warn because the installer is not signed yet: choose *More info → Run anyway*.

The app checks for new versions when it starts and asks before installing one. You can also check from the command palette (⌘K / Ctrl+K → *Check for updates*).

## Your keys and accounts

Quire Notes has no server and no account. Optional services use **your own** credentials, which you enter in the app and which stay on your computer:

- **AI:** a key from [Anthropic](https://console.anthropic.com/), [OpenAI](https://platform.openai.com/api-keys) or [Google AI Studio](https://aistudio.google.com/apikey). Open the AI tab and paste it. Gemini has a free daily quota; when a model's quota runs out the app switches to another one.
- **Google Drive:** create a *Desktop app* OAuth client in [Google Cloud Console](https://console.cloud.google.com/apis/credentials) with the Google Drive API enabled, and paste its client ID and secret in the Google Drive window. The app only asks for the `drive.file` permission, so it only sees the files it creates or that you pick. To open existing or shared Drive files, also enable the Google Picker API and add an API key in the same window. The window walks you through each step.
- **Spellcheck as you type** uses the public [LanguageTool](https://languagetool.org/) service and is off until you turn it on.

## Build from source

You need Node 20+ and Rust (stable).

```bash
npm install
npm run tauri dev     # run in development
npm test              # interface tests
cargo test --manifest-path src-tauri/Cargo.toml   # native tests
npm run tauri build   # installer for your platform
```

Built with Tauri 2, React and Tiptap. The project notes (in Catalan) are in [`docs/ESTAT.md`](docs/ESTAT.md).

### Releasing

1. Bump `version` in `src-tauri/tauri.conf.json` and commit.
2. `git tag v0.2.0 && git push --tags`. GitHub Actions builds the macOS and Windows installers into a draft release.
3. Publish the draft. Installed apps will offer the update.

The release workflow needs the `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` repository secrets (the update signing key, created with `npx tauri signer generate`). Never commit that key.

## Security

See [SECURITY.md](SECURITY.md) for how the app protects your files and keys, and how to report a problem privately.

## License

[MIT](LICENSE)
