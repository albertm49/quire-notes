import { loadCustomFonts } from "./lib/fonts";
import { docTemplates, templateBody } from "./lib/docTemplates";
import type { Editor as TEditor } from "@tiptap/core";
import { create } from "zustand";
import { api, errMsg, type NoteFile, type SearchResults, type TreeNode, type VaultInfo } from "./lib/api";
import { folderOf, newDocContent, parseDoc, serializeDoc, titleFromPath } from "./lib/doc";
import { buildIndex, type LinkIndex } from "./lib/links";
import { SAMPLE_SLIDES } from "./lib/slides";
import { setSpellPrefs, spellPrefs, type LtLang } from "./lib/langtool";
import { locale, t } from "./i18n";
import { drivePick, driveStatus } from "./lib/drive";

export type Mode = "docs" | "notes" | "search" | "graph" | "tags" | "diary";
export type View = "flow" | "page";
/** Pestanyes de l'inspector (panell dret). Les funcions noves hi entren com a pestanya. */
export type InspectorTab = "format" | "page" | "versions" | "comments" | "ai" | "links" | "props";
export type Toast = { msg: string; action?: string; fn?: () => void; error?: boolean; sticky?: boolean; id: number } | null;
export type Jump = { path: string; occurrence: number; text: string; mode: "exact" | "any"; accents: boolean; cs: boolean; seq: number };
export type SearchState = { folder: string; text: string; mode: "exact" | "any"; accents: boolean; cs: boolean };

type S = {
  vault: VaultInfo | null;
  tree: TreeNode[];
  mode: Mode;
  current: string | null;
  /** Què és el document obert: un document normal o una presentació (`kind: slides`). */
  currentKind: "doc" | "slides";
  reloadSeq: number;
  focusTitleSeq: number;
  collapsed: Set<string>;
  selFolder: string;
  renaming: string | null;
  notes: NoteFile[];
  toast: Toast;
  focus: boolean;
  capture: boolean;
  /** Flux (escriptura contínua) o Pàgina (fulls amb marges, com sortirà al PDF). */
  view: View;
  setView: (v: View) => void;
  inspector: InspectorTab | null;
  /** Apartat de la pestanya IA que cal obrir (quan s'hi va des de la barra flotant o ⌘K). */
  aiMode: "review" | "write" | "design" | null;
  setInspector: (t: InspectorTab | null) => void;
  palette: boolean;
  exportOpen: boolean;
  /** Finestra de Google Drive oberta. */
  driveOpen: boolean;
  /** L'editor actiu, perquè la paleta d'ordres i l'inspector hi puguin actuar. */
  editor: TEditor | null;
  toggleTheme: () => void;
  theme: "light" | "dark";
  /** Documents oberts fa poc, del més recent al més antic (per a la paleta). */
  recentDocs: string[];
  shortcuts: boolean;
  /** L'editor hi registra com crear una nota lliure al full que es veu (per a la paleta). */
  freeNoteHere: (() => void) | null;
  /** Afegeix una forma al full que es veu (la posa la vista de pàgina). */
  insertShape: ((shape: string) => void) | null;
  /** Insereix una imatge o obre el diàleg de signatura (l'editor hi posa la funció). */
  insertMedia: ((kind: "image" | "signature" | "cite") => void) | null;
  /** Corrector mentre escrius (LanguageTool): activat i idioma. */
  spell: { on: boolean; lang: LtLang };
  setSpell: (p: Partial<{ on: boolean; lang: LtLang }>) => void;
  /** Enllaços [[…]] de tota la biblioteca, ja resolts (backlinks, graf). */
  links: LinkIndex | null;
  refreshLinks: (now?: boolean) => void;
  /** Obre un enllaç [[…]]: el document si existeix o, si no, en crea un amb aquest nom. */
  followLink: (target: string) => Promise<void>;
  /** Converteix un document de Word en un document de Quire Notes (al costat de l'original, que no es toca). */
  importDocx: (src: { path: string } | { external: string }, opts?: { force?: boolean }) => Promise<void>;
  /** Converteix una presentació de PowerPoint en una presentació de Quire Notes (al costat de l'original, que no es toca). */
  importPptx: (src: { path: string } | { external: string }, opts?: { force?: boolean }) => Promise<void>;
  /** «Obre un document» (⌘O): tria un .md, .docx o .txt de qualsevol lloc i l'obre (o el porta a la biblioteca). */
  openFromDisk: () => Promise<void>;
  /** Obre (o copia a la biblioteca, o converteix) un fitxer de fora donat per la ruta absoluta. */
  openExternal: (abs: string) => Promise<void>;
  /** «Obre des de Google Drive»: el selector de Google, i el que s'hi triï es copia a la biblioteca. */
  openFromDrive: () => Promise<void>;
  search: SearchState;
  results: SearchResults | null;
  searching: boolean;
  jump: Jump | null;
  /** L'editor hi registra una funció que desa els canvis pendents. */
  flush: () => Promise<void>;
  editorDirty: () => boolean;

  setMode: (m: Mode) => void;
  showToast: (msg: string, action?: string, fn?: () => void, error?: boolean, sticky?: boolean) => void;
  fail: (e: unknown) => void;
  openVault: (path: string) => Promise<void>;
  closeVault: () => Promise<void>;
  refreshTree: () => Promise<void>;
  refreshNotes: () => Promise<void>;
  openDoc: (path: string | null, jump?: Omit<Jump, "seq" | "path">) => Promise<void>;
  toggleFolder: (p: string) => void;
  newDoc: (folder?: string) => Promise<void>;
  /** Finestra de plantilles oberta. */
  templatesOpen: boolean;
  /** Selector de referències creuades obert. */
  xrefPick: boolean;
  /** L'equació que s'edita (`pos` null: una de nova). */
  mathEdit: { pos: number | null; display: boolean } | null;
  chartEdit: { pos: number | null } | null;
  /** Com s'obre el proper diàleg de citació («papers»: amb el cercador d'articles). */
  citeStart: "papers" | null;
  /** Etiqueta triada al panell d'etiquetes. */
  tagSel: string | null;
  /** Finestra de tipografies (Google Fonts). */
  fontsOpen: boolean;
  /** PDF obert al lector (en lloc de l'editor). */
  pdf: string | null;
  openPdf: (path: string) => void;
  /** Imatge que s'està editant amb la IA, i què fer amb la versió nova. */
  aiImage: { src: string; apply: (newSrc: string) => void } | null;
  newFromTemplate: (id: string, folder?: string) => Promise<void>;
  /** Presentació nova (diapositives) a la carpeta indicada o a la seleccionada. */
  newSlides: (folder?: string) => Promise<void>;
  newFolder: (parent?: string) => Promise<void>;
  rename: (path: string, name: string, isDoc: boolean) => Promise<string | null>;
  move: (path: string, dest: string) => Promise<void>;
  trash: (path: string, isDoc: boolean) => Promise<void>;
  addNote: (text: string) => Promise<boolean>;
  deleteNote: (n: NoteFile) => Promise<void>;
  convertNote: (n: NoteFile) => Promise<void>;
  setSearch: (p: Partial<SearchState>) => void;
  runSearch: () => Promise<void>;
};

const remap = (p: string | null, from: string, to: string) =>
  p == null ? p : p === from ? to : p.startsWith(from + "/") ? to + p.slice(from.length) : p;

/** Mira el frontmatter per saber si és una presentació. */
async function kindOf(path: string): Promise<"doc" | "slides"> {
  if (!/\.md$/i.test(path)) return "doc";
  try {
    return parseDoc(await api.read(path)).front.kind === "slides" ? "slides" : "doc";
  } catch {
    return "doc";
  }
}

let toastId = 0;
let linksTimer: ReturnType<typeof setTimeout> | undefined;
let linksSeq = 0;
let searchSeq = 0;

export const useStore = create<S>((set, get) => ({
  vault: null,
  tree: [],
  mode: "docs",
  current: null,
  currentKind: "doc",
  reloadSeq: 0,
  focusTitleSeq: 0,
  collapsed: new Set(),
  selFolder: "",
  renaming: null,
  notes: [],
  toast: null,
  focus: false,
  capture: false,
  inspector: loadInspector(),
  setInspector: (tab) => {
    set({ inspector: tab });
    try {
      localStorage.setItem("inkfold.inspector", tab ?? "");
    } catch {
      /* ignorat */
    }
  },
  palette: false,
  exportOpen: false,
  driveOpen: false,
  editor: null,
  theme: currentTheme(),
  recentDocs: [],
  shortcuts: false,
  freeNoteHere: null,
  templatesOpen: false,
  xrefPick: false,
  mathEdit: null,
  chartEdit: null,
  citeStart: null,
  tagSel: null,
  fontsOpen: false,
  pdf: null,
  openPdf: (path) => set({ pdf: path, mode: "docs", selFolder: folderOf(path) }),
  aiImage: null,
  insertShape: null,
  insertMedia: null,
  aiMode: null,
  toggleTheme: () => {
    const r = document.documentElement;
    const dark = currentTheme() === "dark";
    r.dataset.theme = dark ? "light" : "dark";
    set({ theme: dark ? "light" : "dark" });
    try {
      localStorage.setItem("inkfold.theme", r.dataset.theme);
    } catch {
      /* ignorat */
    }
  },
  view: loadView(),
  setView: (v) => {
    set({ view: v });
    try {
      localStorage.setItem("inkfold.view", v);
    } catch {
      /* ignorat */
    }
  },
  spell: spellPrefs(),
  setSpell: (p) => {
    const v = { ...get().spell, ...p };
    setSpellPrefs(v);
    set({ spell: v });
  },
  links: null,
  refreshLinks: (now) => {
    clearTimeout(linksTimer);
    const run = async () => {
      if (!get().vault) return;
      const seq = ++linksSeq;
      try {
        const raw = await api.linkIndex();
        if (seq === linksSeq) set({ links: buildIndex(raw) });
      } catch {
        /* sense índex d'enllaços: els backlinks i el graf queden buits */
      }
    };
    if (now) void run();
    else linksTimer = setTimeout(run, 900);
  },
  followLink: async (target) => {
    const name = target.split("#")[0].trim();
    if (!name) return;
    const cur = get().current;
    let idx = get().links;
    if (!idx) {
      try {
        idx = buildIndex(await api.linkIndex());
        set({ links: idx });
      } catch {
        idx = null;
      }
    }
    const to = idx?.resolve(name, cur ?? undefined);
    if (to) {
      set({ mode: get().mode === "graph" ? "docs" : get().mode });
      await get().openDoc(to);
      return;
    }
    // Encara no existeix: es crea a la mateixa carpeta (o a la indicada a l'enllaç).
    const slash = name.lastIndexOf("/");
    const folder = slash >= 0 ? name.slice(0, slash) : cur ? folderOf(cur) : "";
    const title = slash >= 0 ? name.slice(slash + 1) : name;
    try {
      await get().flush();
      const path = await api.createDoc(folder, title, newDocContent(title));
      await get().refreshTree();
      get().refreshLinks(true);
      await get().openDoc(path);
      get().showToast(t("Document nou: «{title}»", { title }), t("Desfés"), async () => {
        try {
          const back = cur;
          await api.trash(path);
          await get().refreshTree();
          if (back) await get().openDoc(back);
        } catch (e) {
          get().fail(e);
        }
      });
    } catch (e) {
      get().fail(e);
    }
  },
  openFromDisk: async () => {
    const vault = get().vault;
    if (!vault) return;
    let abs: string | null;
    try {
      abs = await api.pickDocument();
    } catch (e) {
      get().fail(e);
      return;
    }
    if (abs) await get().openExternal(abs);
  },
  openFromDrive: async () => {
    try {
      const st = await driveStatus();
      if (!st.connected || !st.has_api_key) {
        set({ driveOpen: true });
        get().showToast(st.connected ? t("Per obrir fitxers de Drive, posa la teva clau de l'API de Google a la finestra de Google Drive.") : t("Per obrir fitxers de Drive, primer connecta Google Drive."));
        return;
      }
      get().showToast(t("Tria els fitxers al navegador…"));
      const r = await drivePick(locale());
      for (const p of r.paths) await get().openExternal(p);
      if (r.skipped.length) get().showToast(t("No s'han pogut obrir: {list}", { list: r.skipped.join(", ") }), undefined, undefined, true);
    } catch (e) {
      get().fail(e);
    }
  },
  openExternal: async (abs) => {
    const vault = get().vault;
    if (!vault) return;
    const root = vault.path.replace(/[\\/]+$/, "");
    const norm = abs.replace(/\\/g, "/");
    const inside = norm.startsWith(root.replace(/\\/g, "/") + "/") ? norm.slice(root.length + 1) : null;
    const isWord = /\.docx$/i.test(abs);
    const isPpt = /\.pptx$/i.test(abs);
    if (/\.pdf$/i.test(abs)) {
      // Un PDF: s'obre al lector (si és de fora, primer se'n fa una còpia a la biblioteca).
      if (inside && !inside.split("/").some((seg) => seg.startsWith("."))) return get().openPdf(inside);
      try {
        const folder = get().selFolder;
        const rel = await api.importPdf(abs, folder);
        await get().refreshTree();
        get().openPdf(rel);
        const file = rel.split("/").pop() ?? "";
        get().showToast(folder ? t("«{file}» copiat a {folder} de la biblioteca. L'original no s'ha tocat.", { file, folder }) : t("«{file}» copiat a l'arrel de la biblioteca. L'original no s'ha tocat.", { file }));
      } catch (e) {
        get().fail(e);
      }
      return;
    }
    if (inside && !inside.split("/").some((seg) => seg.startsWith("."))) {
      // Ja és dins de la biblioteca: s'obre (o es converteix, si és de Word o de PowerPoint).
      if (isWord) return get().importDocx({ path: inside });
      if (isPpt) return get().importPptx({ path: inside });
      if (/\.md$/i.test(inside)) {
        set({ mode: "docs" });
        return get().openDoc(inside);
      }
    }
    if (isWord) return get().importDocx({ external: abs });
    if (isPpt) return get().importPptx({ external: abs });
    // Un .md o .txt de fora: se'n fa una còpia a la carpeta seleccionada (l'original no es toca).
    try {
      const content = await api.readExternalText(abs);
      const file = abs.split(/[\\/]/).pop() || "Document.md";
      const stem = file.replace(/\.(md|markdown|txt)$/i, "");
      const folder = get().selFolder;
      // Un .txt o un .md sense metadades rep les de Quire Notes (títol, estat, dates); un .md que ja en té, es copia tal qual.
      const parsed = parseDoc(content);
      const isTxt = /\.txt$/i.test(file);
      const path = await api.createDoc(folder, stem, isTxt || !Object.keys(parsed.front).length ? newDocContent(stem, isTxt ? content : parsed.body) : content);
      const c = new Set(get().collapsed);
      c.delete(folder);
      set({ collapsed: c, mode: "docs" });
      await get().refreshTree();
      await get().openDoc(path);
      get().showToast(folder ? t("«{file}» copiat a {folder} de la biblioteca. L'original no s'ha tocat.", { file, folder }) : t("«{file}» copiat a l'arrel de la biblioteca. L'original no s'ha tocat.", { file }));
    } catch (e) {
      get().fail(e);
    }
  },
  importDocx: async (src, opts) => {
    const inVault = "path" in src;
    const file = (inVault ? src.path : src.external).split(/[\\/]/).pop() || "Document.docx";
    const stem = file.replace(/\.docx$/i, "");
    const folder = inVault ? folderOf(src.path) : get().selFolder;
    // Si ja s'havia convertit (el .md en guarda l'origen), s'obre el que ja hi ha.
    if (inVault && !opts?.force) {
      const done = get().links?.docs.find((d) => d.folder === folder && d.props.origen === file);
      if (done) {
        await get().openDoc(done.path);
        set({ mode: "docs" });
        get().showToast(t("Ja l'havies convertit: s'obre «{title}»", { title: done.title }), t("Torna a convertir"), () => void get().importDocx(src, { force: true }));
        return;
      }
    }
    get().showToast(t("Convertint «{file}»…", { file }));
    try {
      const b64 = inVault ? await api.readDocx(src.path) : await api.readExternalDocx(src.external);
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      // mammoth és gran: es carrega només quan cal.
      const { docxToMarkdown, placeImages } = await import("./lib/docxImport");
      const r = await docxToMarkdown(bytes.buffer);
      const title = r.title || stem;
      await get().flush();
      const path = await api.createDoc(folder, stem, newDocContent(title, "", { origen: file }));
      const paths: string[] = [];
      for (const im of r.images) {
        try {
          paths.push(await api.saveAsset(path, im.name, im.data));
        } catch {
          paths.push("");
        }
      }
      // La pàgina del Word (mida, marges, tipografia, capçalera i peu) passa als estils de pàgina del document.
      const page = r.page ? { tpl: "Personalitzada", ...r.page } : undefined;
      // Si la capçalera o el peu de Word eren el títol, es posa el codi {títol} (així segueix el títol si el canvies).
      if (page) for (const k of ["header", "footer"] as const) if (page[k]) page[k] = page[k]!.split(title).join("{títol}");
      await api.write(path, newDocContent(title, placeImages(r.markdown, paths), { origen: file, ...(page ? { page } : {}) }));
      const c = new Set(get().collapsed);
      c.delete(folder);
      set({ collapsed: c, mode: "docs" });
      await get().refreshTree();
      get().refreshLinks(true);
      await get().openDoc(path);
      const n = r.images.length;
      get().showToast(
        n === 0
          ? t("«{file}» convertit. L'original de Word no s'ha tocat.", { file })
          : n === 1
            ? t("«{file}» convertit amb 1 imatge. L'original de Word no s'ha tocat.", { file })
            : t("«{file}» convertit amb {n} imatges. L'original de Word no s'ha tocat.", { file, n }),
      );
    } catch (e) {
      get().showToast(t("No s'ha pogut convertir «{file}»: {err}", { file, err: errMsg(e) }), undefined, undefined, true);
    }
  },
  importPptx: async (src, opts) => {
    const inVault = "path" in src;
    const file = (inVault ? src.path : src.external).split(/[\\/]/).pop() || "Presentació.pptx";
    const stem = file.replace(/\.pptx$/i, "");
    const folder = inVault ? folderOf(src.path) : get().selFolder;
    if (inVault && !opts?.force) {
      const done = get().links?.docs.find((d) => d.folder === folder && d.props.origen === file);
      if (done) {
        await get().openDoc(done.path);
        set({ mode: "docs" });
        get().showToast(t("Ja l'havies convertida: s'obre «{title}»", { title: done.title }), t("Torna a convertir"), () => void get().importPptx(src, { force: true }));
        return;
      }
    }
    get().showToast(t("Convertint «{file}»…", { file }));
    try {
      const b64 = inVault ? await api.readDocx(src.path) : await api.readExternalDocx(src.external);
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const { pptxToSlides, placeSlideImages } = await import("./lib/pptxImport");
      const r = await pptxToSlides(bytes.buffer);
      const title = r.title || stem;
      await get().flush();
      const meta = { origen: file, kind: "slides", slides: { theme: r.theme, ratio: r.ratio } };
      const path = await api.createDoc(folder, stem, newDocContent(title, "", meta));
      const paths: string[] = [];
      for (const im of r.images) {
        try {
          paths.push(await api.saveAsset(path, im.name, im.data));
        } catch {
          paths.push("");
        }
      }
      await api.write(path, newDocContent(title, placeSlideImages(r.markdown, paths), meta));
      const c = new Set(get().collapsed);
      c.delete(folder);
      set({ collapsed: c, mode: "docs" });
      await get().refreshTree();
      get().refreshLinks(true);
      await get().openDoc(path);
      get().showToast(
        r.slides.length === 1
          ? t("«{file}» convertida: 1 diapositiva. L'original de PowerPoint no s'ha tocat.", { file })
          : t("«{file}» convertida: {n} diapositives. L'original de PowerPoint no s'ha tocat.", { file, n: r.slides.length }),
      );
    } catch (e) {
      get().showToast(t("No s'ha pogut convertir «{file}»: {err}", { file, err: errMsg(e) }), undefined, undefined, true);
    }
  },
  search: { folder: "", text: "", mode: "exact", accents: true, cs: false },
  results: null,
  searching: false,
  jump: null,
  flush: async () => {},
  editorDirty: () => false,

  setMode: (m) => set({ mode: m }),
  showToast: (msg, action, fn, error, sticky) => set({ toast: { msg, action, fn, error, sticky, id: ++toastId } }),
  fail: (e) => get().showToast(errMsg(e), undefined, undefined, true),

  openVault: async (path) => {
    try {
      const info = await api.openVault(path);
      set({ vault: info, current: null, collapsed: new Set(), selFolder: "", results: null, links: null });
      // Les tipografies importades viuen a la biblioteca.
      void loadCustomFonts();
      get().refreshLinks(true);
      await Promise.all([get().refreshTree(), get().refreshNotes()]);
      const first = findFirstDoc(get().tree, "Benvinguda a Quire Notes") || findFirstDoc(get().tree, "Benvinguda a Inkfold") || findFirstDoc(get().tree, "Benvinguda a Quire") || findFirstDoc(get().tree);
      if (first) await get().openDoc(first);
    } catch (e) {
      get().fail(e);
    }
  },
  closeVault: async () => {
    await get().flush();
    await api.closeVault();
    set({ vault: null, tree: [], current: null, notes: [], results: null, links: null, toast: null });
  },
  refreshTree: async () => {
    get().refreshLinks();
    try {
      set({ tree: await api.tree() });
    } catch (e) {
      get().fail(e);
    }
  },
  refreshNotes: async () => {
    try {
      set({ notes: await api.notes() });
    } catch (e) {
      get().fail(e);
    }
  },
  openDoc: async (path, jump) => {
    await get().flush();
    const j = path && jump ? { ...jump, path, seq: Date.now() } : null;
    if (path === get().current) {
      set({ jump: j, pdf: null });
      return;
    }
    const currentKind = path ? await kindOf(path) : "doc";
    set({
      current: path,
      currentKind,
      pdf: null,
      jump: j,
      selFolder: path ? folderOf(path) : get().selFolder,
      recentDocs: path ? [path, ...get().recentDocs.filter((p) => p !== path)].slice(0, 8) : get().recentDocs,
    });
  },
  toggleFolder: (p) => {
    const c = new Set(get().collapsed);
    c.has(p) ? c.delete(p) : c.add(p);
    set({ collapsed: c, selFolder: p });
  },
  newDoc: async (folder) => {
    const f = folder ?? get().selFolder;
    try {
      const path = await api.createDoc(f, "Sense títol", newDocContent("Sense títol"));
      const c = new Set(get().collapsed);
      c.delete(f);
      set({ collapsed: c });
      await get().refreshTree();
      await get().openDoc(path);
      set({ focusTitleSeq: Date.now(), mode: "docs" });
    } catch (e) {
      get().fail(e);
    }
  },
  newFromTemplate: async (id, folder) => {
    const tp = docTemplates().find((x) => x.id === id);
    if (!tp) return;
    const f = folder ?? get().selFolder;
    try {
      const path = await api.createDoc(f, tp.title, newDocContent(tp.title, templateBody(tp), { page: tp.page }));
      const c = new Set(get().collapsed);
      c.delete(f);
      set({ collapsed: c, templatesOpen: false });
      await get().refreshTree();
      await get().openDoc(path);
      // Les plantilles es veuen com són a la vista de pàgina.
      set({ mode: "docs" });
      get().setView("page");
    } catch (e) {
      get().fail(e);
    }
  },
  newSlides: async (folder) => {
    const f = folder ?? get().selFolder;
    try {
      const title = "Presentació sense títol";
      const path = await api.createDoc(f, title, newDocContent(title, SAMPLE_SLIDES(title), { kind: "slides", slides: { theme: "paper", ratio: "16:9" } }));
      const c = new Set(get().collapsed);
      c.delete(f);
      set({ collapsed: c });
      await get().refreshTree();
      await get().openDoc(path);
      set({ mode: "docs" });
    } catch (e) {
      get().fail(e);
    }
  },
  newFolder: async (parent) => {
    try {
      const p = await api.createFolder(parent ?? "", "Carpeta nova");
      if (parent) {
        const c = new Set(get().collapsed);
        c.delete(parent);
        set({ collapsed: c });
      }
      await get().refreshTree();
      set({ renaming: p, selFolder: p });
    } catch (e) {
      get().fail(e);
    }
  },
  rename: async (path, name, isDoc) => {
    name = name.trim();
    if (!name || name === titleFromPath(path)) return path;
    try {
      const cur = get().current;
      const touchesCurrent = cur != null && (cur === path || cur.startsWith(path + "/"));
      if (touchesCurrent) await get().flush();
      const np = await api.rename(path, name);
      let relinked: string[] = [];
      if (isDoc) {
        // El títol del document segueix el nom del fitxer.
        const src = await api.read(np);
        const d = parseDoc(src);
        if (d.front.title !== name) await api.write(np, serializeDoc({ ...d.front, title: name }, d.body));
        // Els enllaços [[nom antic]] dels altres documents passen a dir el nom nou.
        try {
          relinked = await api.rewriteLinks(path, np);
        } catch {
          relinked = [];
        }
      }
      if (relinked.length) {
        const n = relinked.length;
        setTimeout(() => get().showToast(n === 1 ? t("S'han actualitzat els enllaços d'1 document") : t("S'han actualitzat els enllaços de {n} documents", { n })), 50);
      }
      set({
        current: remap(cur, path, np),
        selFolder: remap(get().selFolder, path, np) ?? "",
        reloadSeq: (touchesCurrent && isDoc) || (cur != null && relinked.includes(cur)) ? get().reloadSeq + 1 : get().reloadSeq,
      });
      await get().refreshTree();
      return np;
    } catch (e) {
      get().fail(e);
      return null;
    }
  },
  move: async (path, dest) => {
    if (folderOf(path) === dest) return;
    try {
      const cur = get().current;
      if (cur && (cur === path || cur.startsWith(path + "/"))) await get().flush();
      const np = await api.move(path, dest);
      const c = new Set(get().collapsed);
      c.delete(dest);
      set({ current: remap(cur, path, np), collapsed: c });
      await get().refreshTree();
      const name = titleFromPath(path);
      get().showToast(dest ? t("«{name}» mogut a {dest}", { name, dest }) : t("«{name}» mogut a l'arrel", { name }), t("Desfés"), async () => {
        try {
          const back = await api.move(np, folderOf(path));
          set({ current: remap(get().current, np, back) });
          await get().refreshTree();
        } catch (e) {
          get().fail(e);
        }
      });
    } catch (e) {
      get().fail(e);
    }
  },
  trash: async (path, isDoc) => {
    try {
      const cur = get().current;
      const hit = cur != null && (cur === path || cur.startsWith(path + "/"));
      if (hit) await get().flush();
      const tr = await api.trash(path);
      if (hit) set({ current: null });
      await get().refreshTree();
      const word = /\.docx$/i.test(path);
      get().showToast(word ? t("Document de Word a la paperera") : isDoc ? t("Document a la paperera") : t("Carpeta a la paperera"), t("Desfés"), async () => {
        try {
          const back = await api.restore(tr, path);
          await get().refreshTree();
          if (isDoc) await get().openDoc(back);
        } catch (e) {
          get().fail(e);
        }
      });
    } catch (e) {
      get().fail(e);
    }
  },
  addNote: async (text) => {
    text = text.trim();
    if (!text || !get().vault) return false;
    try {
      await api.createNote(text + "\n");
      await get().refreshNotes();
      return true;
    } catch (e) {
      get().fail(e);
      return false;
    }
  },
  deleteNote: async (n) => {
    try {
      const tr = await api.trash(n.path);
      await get().refreshNotes();
      get().showToast(t("Nota esborrada"), t("Desfés"), async () => {
        await api.restore(tr, n.path);
        await get().refreshNotes();
      });
    } catch (e) {
      get().fail(e);
    }
  },
  convertNote: async (n) => {
    try {
      const text = parseDoc(n.content).body.trim();
      const tags = [...text.matchAll(/(?:^|\s)#([\p{L}\p{N}_-]+)/gu)].map((m) => m[1]);
      const clean = text.replace(/(^|\s)#[\p{L}\p{N}_-]+/gu, "$1").replace(/[ \t]+/g, " ").trim();
      const firstLine = clean.split("\n")[0];
      const first = (firstLine.split(/(?<=[.!?»])\s/)[0] || firstLine).replace(/[.:]$/, "").trim();
      const title = first.length > 60 ? first.slice(0, 57).trimEnd() + "…" : first || "Nota";
      const path = await api.createDoc("Entrada", title, newDocContent(title, clean, { tags }));
      await api.trash(n.path);
      const c = new Set(get().collapsed);
      c.delete("Entrada");
      set({ collapsed: c, mode: "docs" });
      await Promise.all([get().refreshTree(), get().refreshNotes()]);
      await get().openDoc(path);
      get().showToast(t("Nota convertida en document a Entrada"));
    } catch (e) {
      get().fail(e);
    }
  },
  setSearch: (p) => set({ search: { ...get().search, ...p } }),
  runSearch: async () => {
    const s = get().search;
    if (!s.text.trim() || !get().vault) {
      set({ results: null, searching: false });
      return;
    }
    const seq = ++searchSeq;
    set({ searching: true });
    try {
      await get().flush();
      const r = await api.search({ folder: s.folder, text: s.text, mode: s.mode, ignoreAccents: s.accents, caseSensitive: s.cs });
      if (seq === searchSeq) set({ results: r, searching: false });
    } catch (e) {
      if (seq === searchSeq) set({ searching: false });
      get().fail(e);
    }
  },
}));

export function findFirstDoc(nodes: TreeNode[], name?: string): string | null {
  for (const n of nodes) {
    if (n.kind === "doc" && (!name || n.name === name)) return n.path;
    const c = findFirstDoc(n.children, name);
    if (c) return c;
  }
  return null;
}

export function allFolders(nodes: TreeNode[], depth = 0, out: { path: string; name: string; depth: number }[] = []) {
  for (const n of nodes)
    if (n.kind === "folder") {
      out.push({ path: n.path, name: n.name, depth });
      allFolders(n.children, depth + 1, out);
    }
  return out;
}

const PALETTE = ["--c1", "--c2", "--c3", "--c4", "--c5"];
/** Color estable per carpeta de primer nivell. */
export function folderColor(path: string) {
  const top = path.split("/")[0];
  if (!top) return "--ink-3";
  let h = 0;
  for (const ch of top) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

function loadView(): View {
  try {
    return localStorage.getItem("inkfold.view") === "page" ? "page" : "flow";
  } catch {
    return "flow";
  }
}

function loadInspector(): InspectorTab | null {
  try {
    const v = localStorage.getItem("inkfold.inspector");
    return v === "format" || v === "page" || v === "versions" || v === "comments" || v === "ai" || v === "links" || v === "props" ? v : null;
  } catch {
    return null;
  }
}

export function currentTheme(): "light" | "dark" {
  if (typeof document === "undefined") return "light";
  const t = document.documentElement.dataset.theme;
  if (t === "dark" || t === "light") return t;
  return typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
