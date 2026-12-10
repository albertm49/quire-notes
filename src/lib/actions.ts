// Totes les accions de l'app en un sol lloc, amb el nom, la icona i la drecera. Les fan servir la barra de menús
// del Mac i la cinta d'eines de sobre del document, perquè una funció nova aparegui als dos llocs alhora.
import type { Editor as TEditor } from "@tiptap/core";
import { t } from "../i18n";
import { useStore } from "../store";
import { itemById } from "../components/InsertMenu";
import { newCommentId } from "../editor/comment";
import { resolveAll, revisionsOf } from "../editor/revision";
import { openDiaryDay } from "../components/DiaryPane";
import { isoDay } from "./diary";
import { checkForUpdate } from "./update";
import { api } from "./api";

export type Action = {
  id: string;
  label: string;
  icon: string;
  /** Drecera tal com es mostra (⌘B). */
  keys?: string;
  /** La mateixa drecera per al menú natiu (CmdOrCtrl+B). Només per a les que l'app ja atén igual. */
  accel?: string;
  /** Només té sentit amb un document obert a l'editor. */
  doc?: boolean;
  run: () => void;
  active?: (e: TEditor) => boolean;
};

const st = () => useStore.getState();
const ed = () => st().editor;
const ch = () => ed()!.chain().focus();
const needDoc = (fn: (e: TEditor) => void) => () => {
  const e = ed();
  if (!e || !st().current) return st().showToast(t("Obre un document primer."));
  fn(e);
};
const ins = (id: string) => needDoc((e) => itemById(id).run(e));

function comment(e: TEditor) {
  if (e.state.selection.empty) return st().showToast(t("Selecciona el text que vols comentar."));
  const id = newCommentId();
  e.chain().focus().setMark("comment", { id, text: "" }).run();
  requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("inkfold:open-comment", { detail: { id, isNew: true } })));
}

function resolveEverything(accept: boolean) {
  return needDoc((e) => {
    const n = revisionsOf(e.state.doc).length;
    if (!n) return st().showToast(t("No hi ha canvis suggerits en aquest document."));
    resolveAll(e, accept);
    st().showToast(accept ? t("S'han acceptat {n} canvis", { n }) : t("S'han rebutjat {n} canvis", { n }));
  });
}

function editHF(which: "header" | "footer") {
  return needDoc(() => {
    st().setView("page");
    st().setInspector("page");
    setTimeout(() => window.dispatchEvent(new CustomEvent("inkfold:edit-hf", { detail: which })), 80);
  });
}

const A = (a: Action) => a;

export const ACTIONS = {
  // Fitxer
  newDoc: A({ id: "newDoc", label: t("Document nou"), icon: "plus", keys: "⌘N", accel: "CmdOrCtrl+N", run: () => void st().newDoc() }),
  template: A({ id: "template", label: t("Document des d'una plantilla…"), icon: "template", run: () => useStore.setState({ templatesOpen: true }) }),
  newSlides: A({ id: "newSlides", label: t("Presentació nova"), icon: "slides", run: () => void st().newSlides() }),
  newFolder: A({ id: "newFolder", label: t("Carpeta nova"), icon: "fplus", run: () => void st().newFolder() }),
  open: A({ id: "open", label: t("Obre…"), icon: "open", keys: "⌘O", accel: "CmdOrCtrl+O", run: () => void st().openFromDisk() }),
  importDocx: A({
    id: "importDocx",
    label: t("Importa un Word (.docx)…"),
    icon: "word",
    run: async () => {
      const f = await api.pickDocx();
      if (f) await st().importDocx({ external: f });
    },
  }),
  drive: A({ id: "drive", label: t("Google Drive…"), icon: "cloud", run: () => useStore.setState({ driveOpen: true }) }),
  driveOpen: A({ id: "driveOpen", label: t("Obre des de Google Drive…"), icon: "cloud", run: () => void st().openFromDrive() }),
  save: A({ id: "save", label: t("Desa"), icon: "download", keys: "⌘S", accel: "CmdOrCtrl+S", run: () => void st().flush().then(() => st().showToast(t("Desat"))) }),
  export: A({ id: "export", label: t("Exporta (PDF, Word, HTML…)"), icon: "download", keys: "⌘P", accel: "CmdOrCtrl+P", doc: true, run: needDoc(() => useStore.setState({ exportOpen: true })) }),
  note: A({ id: "note", label: t("Nota ràpida"), icon: "note", keys: "⌘J", accel: "CmdOrCtrl+J", run: () => useStore.setState({ capture: true }) }),
  today: A({ id: "today", label: t("Nota d'avui"), icon: "calendar", keys: "⌘⇧D", accel: "CmdOrCtrl+Shift+D", run: () => (useStore.setState({ mode: "diary" }), void openDiaryDay(isoDay(new Date()))) }),

  // Edició
  undo: A({ id: "undo", label: t("Desfés"), icon: "undo", keys: "⌘Z", doc: true, run: needDoc(() => ch().undo().run()) }),
  redo: A({ id: "redo", label: t("Refés"), icon: "redo", keys: "⌘⇧Z", doc: true, run: needDoc(() => ch().redo().run()) }),
  findAll: A({ id: "findAll", label: t("Cerca a la carpeta"), icon: "search", keys: "⌘⇧F", accel: "CmdOrCtrl+Shift+F", run: () => useStore.setState({ mode: "search", focus: false }) }),
  palette: A({ id: "palette", label: t("Totes les ordres…"), icon: "command", keys: "⌘K", accel: "CmdOrCtrl+K", run: () => useStore.setState({ palette: true }) }),

  // Format
  bold: A({ id: "bold", label: t("Negreta"), icon: "bold", keys: "⌘B", doc: true, run: needDoc(() => ch().toggleBold().run()), active: (e) => e.isActive("bold") }),
  italic: A({ id: "italic", label: t("Cursiva"), icon: "italic", keys: "⌘I", doc: true, run: needDoc(() => ch().toggleItalic().run()), active: (e) => e.isActive("italic") }),
  strike: A({ id: "strike", label: t("Ratllat"), icon: "strike", doc: true, run: needDoc(() => ch().toggleStrike().run()), active: (e) => e.isActive("strike") }),
  color: A({ id: "color", label: t("Color i ressaltat…"), icon: "palette", doc: true, run: needDoc(() => st().setInspector("format")) }),
  clearFormat: A({ id: "clearFormat", label: t("Treu el format"), icon: "eraser", doc: true, run: needDoc(() => ch().unsetAllMarks().run()) }),
  p: A({ id: "p", label: t("Text normal"), icon: "paragraph", doc: true, run: ins("p"), active: (e) => e.isActive("paragraph") }),
  h1: A({ id: "h1", label: t("Títol gran"), icon: "h1", doc: true, run: ins("h1"), active: (e) => e.isActive("heading", { level: 1 }) }),
  h2: A({ id: "h2", label: t("Títol"), icon: "h2", doc: true, run: ins("h2"), active: (e) => e.isActive("heading", { level: 2 }) }),
  h3: A({ id: "h3", label: t("Subtítol"), icon: "h3", doc: true, run: ins("h3"), active: (e) => e.isActive("heading", { level: 3 }) }),
  ul: A({ id: "ul", label: t("Llista"), icon: "list", doc: true, run: ins("ul"), active: (e) => e.isActive("bulletList") }),
  ol: A({ id: "ol", label: t("Llista numerada"), icon: "olist", doc: true, run: ins("ol"), active: (e) => e.isActive("orderedList") }),
  tasks: A({ id: "tasks", label: t("Tasques"), icon: "check", doc: true, run: ins("tasks"), active: (e) => e.isActive("taskList") }),
  quote: A({ id: "quote", label: t("Cita destacada"), icon: "quote", doc: true, run: ins("quote"), active: (e) => e.isActive("blockquote") }),
  left: A({ id: "left", label: t("Alinea a l'esquerra"), icon: "alignLeft", keys: "⌘⇧L", doc: true, run: needDoc(() => ch().setTextAlign("left").run()), active: (e) => e.isActive({ textAlign: "left" }) }),
  center: A({ id: "center", label: t("Centra"), icon: "alignCenter", keys: "⌘⇧E", doc: true, run: needDoc(() => ch().setTextAlign("center").run()), active: (e) => e.isActive({ textAlign: "center" }) }),
  right: A({ id: "right", label: t("Alinea a la dreta"), icon: "alignRight", keys: "⌘⇧R", doc: true, run: needDoc(() => ch().setTextAlign("right").run()), active: (e) => e.isActive({ textAlign: "right" }) }),
  justify: A({ id: "justify", label: t("Justifica"), icon: "alignJustify", keys: "⌘⇧J", doc: true, run: needDoc(() => ch().setTextAlign("justify").run()), active: (e) => e.isActive({ textAlign: "justify" }) }),
  formatPanel: A({ id: "formatPanel", label: t("Panell de format"), icon: "inspector", keys: "⌘⌥I", accel: "CmdOrCtrl+Alt+I", run: () => st().setInspector(st().inspector ? null : "format") }),
  fonts: A({ id: "fonts", label: t("Tipografies…"), icon: "type", run: () => useStore.setState({ fontsOpen: true }) }),

  // Insereix
  image: A({ id: "image", label: t("Imatge"), icon: "image", doc: true, run: ins("img") }),
  table: A({ id: "table", label: t("Taula"), icon: "table", doc: true, run: ins("taula") }),
  shape: A({ id: "shape", label: t("Forma"), icon: "shapes", doc: true, run: ins("forma") }),
  diagram: A({ id: "diagram", label: t("Diagrama"), icon: "diagram", doc: true, run: ins("diagram") }),
  chart: A({ id: "chart", label: t("Gràfic"), icon: "chart", doc: true, run: ins("chart") }),
  math: A({ id: "math", label: t("Equació"), icon: "math", doc: true, run: ins("math") }),
  columns: A({ id: "columns", label: t("Columnes"), icon: "columns", doc: true, run: ins("cols") }),
  signature: A({ id: "signature", label: t("Signatura"), icon: "signature", doc: true, run: ins("sig") }),
  freeNote: A({ id: "freeNote", label: t("Nota lliure al full"), icon: "freeText", doc: true, run: needDoc(() => (st().setView("page"), setTimeout(() => st().freeNoteHere?.(), 120))) }),
  docLink: A({ id: "docLink", label: t("Enllaç a un document"), icon: "link", doc: true, run: ins("link") }),
  code: A({ id: "code", label: t("Bloc de codi"), icon: "code", doc: true, run: ins("code") }),
  hr: A({ id: "hr", label: t("Separador"), icon: "hr", doc: true, run: ins("hr") }),
  pageBreak: A({ id: "pageBreak", label: t("Salt de pàgina"), icon: "pagebreak", keys: "⌘↵", doc: true, run: ins("salt") }),

  // Referències
  cite: A({ id: "cite", label: t("Citació"), icon: "cite", doc: true, run: ins("cite") }),
  findPapers: A({ id: "findPapers", label: t("Cerca articles"), icon: "paper", doc: true, run: needDoc(() => (useStore.setState({ citeStart: "papers" }), st().insertMedia?.("cite"))) }),
  bib: A({ id: "bib", label: t("Bibliografia"), icon: "bib", doc: true, run: ins("bib") }),
  footnote: A({ id: "footnote", label: t("Nota al peu"), icon: "footnote", keys: "⌘⌥F", doc: true, run: ins("fn") }),
  toc: A({ id: "toc", label: t("Índex"), icon: "toc", doc: true, run: ins("toc") }),
  capFig: A({ id: "capFig", label: t("Peu de figura"), icon: "caption", doc: true, run: ins("capfig") }),
  capTbl: A({ id: "capTbl", label: t("Peu de taula"), icon: "caption", doc: true, run: ins("captbl") }),
  xref: A({ id: "xref", label: t("Referència creuada"), icon: "link", doc: true, run: ins("xref") }),
  figList: A({ id: "figList", label: t("Índex de figures"), icon: "toc", doc: true, run: ins("figlist") }),
  tblList: A({ id: "tblList", label: t("Índex de taules"), icon: "toc", doc: true, run: ins("tbllist") }),

  // Revisió
  comment: A({ id: "comment", label: t("Comentari nou"), icon: "comment", keys: "⌘⌥M", doc: true, run: needDoc(comment) }),
  comments: A({ id: "comments", label: t("Comentaris i canvis"), icon: "comment", doc: true, run: needDoc(() => st().setInspector("comments")) }),
  acceptAll: A({ id: "acceptAll", label: t("Accepta tots els canvis"), icon: "check", doc: true, run: resolveEverything(true) }),
  rejectAll: A({ id: "rejectAll", label: t("Rebutja tots els canvis"), icon: "x", doc: true, run: resolveEverything(false) }),
  aiReview: A({ id: "aiReview", label: t("Revisa amb la IA"), icon: "sparkle", doc: true, run: needDoc(() => useStore.setState({ inspector: "ai", aiMode: "review" })) }),
  aiWrite: A({ id: "aiWrite", label: t("Ajuda per redactar"), icon: "sparkle", doc: true, run: needDoc(() => useStore.setState({ inspector: "ai", aiMode: "write" })) }),
  spell: A({ id: "spell", label: t("Corrector mentre escric"), icon: "spell", run: () => st().setSpell({ on: !st().spell.on }) }),
  versions: A({ id: "versions", label: t("Versions"), icon: "history", doc: true, run: needDoc(() => st().setInspector("versions")) }),

  // Pàgina i visualització
  flow: A({ id: "flow", label: t("Vista Flux"), icon: "paragraph", doc: true, run: needDoc(() => st().setView("flow")) }),
  page: A({ id: "page", label: t("Vista Pàgina"), icon: "page", doc: true, run: needDoc(() => st().setView("page")) }),
  pageSetup: A({ id: "pageSetup", label: t("Pàgina i estils"), icon: "page", doc: true, run: needDoc(() => (st().setView("page"), st().setInspector("page"))) }),
  header: A({ id: "header", label: t("Capçalera"), icon: "header", doc: true, run: editHF("header") }),
  footer: A({ id: "footer", label: t("Peu de pàgina"), icon: "footer", doc: true, run: editHF("footer") }),
  aiDesign: A({ id: "aiDesign", label: t("Disseny amb la IA"), icon: "sparkle", doc: true, run: needDoc(() => useStore.setState({ inspector: "ai", aiMode: "design" })) }),
  library: A({ id: "library", label: t("Biblioteca"), icon: "files", run: () => st().setMode("docs") }),
  diary: A({ id: "diary", label: t("Diari"), icon: "calendar", run: () => st().setMode("diary") }),
  tags: A({ id: "tags", label: t("Etiquetes"), icon: "tag", run: () => useStore.setState({ mode: "tags", tagSel: null }) }),
  graph: A({ id: "graph", label: t("Graf de la biblioteca"), icon: "graph", keys: "⌘⇧G", accel: "CmdOrCtrl+Shift+G", run: () => useStore.setState({ mode: "graph", focus: false }) }),
  focus: A({ id: "focus", label: t("Mode enfocament"), icon: "focus", keys: "⌘.", accel: "CmdOrCtrl+.", run: () => useStore.setState({ focus: !st().focus }) }),
  theme: A({ id: "theme", label: t("Tema clar o fosc"), icon: "moon", run: () => st().toggleTheme() }),
  ribbon: A({ id: "ribbon", label: t("Mostra o amaga la barra d'eines"), icon: "inspector", run: () => window.dispatchEvent(new CustomEvent("inkfold:ribbon-toggle")) }),

  // Ajuda
  shortcuts: A({ id: "shortcuts", label: t("Dreceres de teclat"), icon: "keyboard", run: () => useStore.setState({ shortcuts: true }) }),
  update: A({ id: "update", label: t("Cerca actualitzacions"), icon: "download", run: () => void checkForUpdate(true) }),
} satisfies Record<string, Action>;

export type ActionId = keyof typeof ACTIONS;
