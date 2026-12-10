// Què es pot inserir al document. La mateixa llista alimenta el menú «/», el botó «+» del marge
// i la paleta d'ordres, perquè cada bloc nou aparegui a tot arreu alhora.
import type { Editor as TEditor } from "@tiptap/core";
import { useState } from "react";
import { fold } from "../lib/doc";
import { useStore } from "../store";
import { insertFootnote } from "../editor/footnote";
import { Icon } from "./Icon";
import { DIAGRAM_SAMPLES } from "../lib/diagram";
import { insertCaptionAfter } from "../editor/caption";
import { SHAPES, shapeIcon, shapeLabel, type ShapeKind } from "../lib/shapes";
import { t } from "../i18n";

export type TableSize = { cols: number; rows: number };
export type InsertItem = {
  id: string;
  label: string;
  /** El nom en català: la cerca del menú «/» també el troba en qualsevol idioma. */
  ca?: string;
  hint: string;
  icon: string;
  group: "Text" | "Pàgina";
  keys: string;
  /** S'insereix on hi ha el cursor, dins de la línia (no en una línia nova). */
  inline?: boolean;
  run: (e: TEditor, size?: TableSize) => void;
};

export const DEFAULT_TABLE: TableSize = { cols: 3, rows: 3 };

export const INSERT_ITEMS: InsertItem[] = [
  { id: "p", label: t("Text"), ca: "Text", hint: t("Paràgraf normal"), icon: "paragraph", group: "Text", keys: "text paragraf", run: (e) => e.chain().focus().setParagraph().run() },
  { id: "h1", label: t("Títol gran"), ca: "Títol gran", hint: t("Encapçalament principal"), icon: "h1", group: "Text", keys: "titol gran h1", run: (e) => e.chain().focus().toggleHeading({ level: 1 }).run() },
  { id: "h2", label: t("Títol"), ca: "Títol", hint: t("Secció"), icon: "h2", group: "Text", keys: "titol seccio h2", run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run() },
  { id: "h3", label: t("Subtítol"), ca: "Subtítol", hint: t("Subsecció"), icon: "h3", group: "Text", keys: "subtitol subseccio h3", run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run() },
  { id: "ul", label: t("Llista"), ca: "Llista", hint: t("Punts"), icon: "list", group: "Text", keys: "llista punts ul", run: (e) => e.chain().focus().toggleBulletList().run() },
  { id: "ol", label: t("Llista numerada"), ca: "Llista numerada", hint: t("Passos ordenats"), icon: "olist", group: "Text", keys: "llista numerada passos ol", run: (e) => e.chain().focus().toggleOrderedList().run() },
  { id: "tasks", label: t("Llista de tasques"), ca: "Llista de tasques", hint: t("Caselles per marcar · escriu «[ ] »"), icon: "check", group: "Text", keys: "tasques tasca casella checklist todo fer", run: (e) => e.chain().focus().toggleTaskList().run() },
  { id: "quote", label: t("Cita"), ca: "Cita", hint: t("Text destacat"), icon: "quote", group: "Text", keys: "cita quote", run: (e) => e.chain().focus().toggleBlockquote().run() },
  { id: "xref", label: t("Referència a una figura o taula"), ca: "Referència a una figura o taula", hint: t("«vegeu la figura 3», i es renumera sola"), icon: "link", group: "Text", keys: "referencia creuada figura taula vegeu xref", inline: true, run: () => useStore.setState({ xrefPick: true }) },
  { id: "fn", label: t("Nota al peu"), ca: "Nota al peu", hint: t("Al peu del full, numerada sola · ⌘⌥F"), icon: "footnote", group: "Text", keys: "nota peu footnote", inline: true, run: (e) => void insertFootnote(e) },
  { id: "cite", label: t("Citació"), ca: "Citació", hint: t("Cita una font; surt a la bibliografia"), icon: "cite", group: "Text", keys: "citacio referencia font autor apa cita bibliografica", inline: true, run: () => useStore.getState().insertMedia?.("cite") },
  { id: "papers", label: t("Cerca articles"), ca: "Cerca articles", hint: t("Busca publicacions, afegeix-les a la bibliografia i baixa'n el PDF"), icon: "paper", group: "Text", keys: "articles cercar publicacions papers openalex recerca investigacio", inline: true, run: () => (useStore.setState({ citeStart: "papers" }), useStore.getState().insertMedia?.("cite")) },
  { id: "link", label: t("Enllaç a un document"), ca: "Enllaç a un document", hint: t("Escriu [[ i tria'n un de la biblioteca"), icon: "link", group: "Text", keys: "enllac document wiki link backlink", inline: true, run: (e) => e.chain().focus().insertContent("[[").run() },
  { id: "code", label: t("Bloc de codi"), ca: "Bloc de codi", hint: t("Monoespaiat"), icon: "code", group: "Text", keys: "codi code", run: (e) => e.chain().focus().toggleCodeBlock().run() },
  {
    id: "taula",
    label: t("Taula"), ca: "Taula",
    hint: t("Escriu «/taula 3 4» per a 3 columnes i 4 files"),
    icon: "table",
    group: "Pàgina",
    keys: "taula table",
    run: (e, size = DEFAULT_TABLE) => e.chain().focus().insertTable({ cols: size.cols, rows: size.rows, withHeaderRow: true }).run(),
  },
  { id: "img", label: t("Imatge"), ca: "Imatge", hint: t("Des d'un fitxer; també pots enganxar-la o arrossegar-la"), icon: "image", group: "Pàgina", keys: "imatge foto image figura", run: () => useStore.getState().insertMedia?.("image") },
  { id: "sig", label: t("Signatura"), ca: "Signatura", hint: t("Dibuixada, d'una imatge o desada"), icon: "signature", group: "Pàgina", keys: "signatura firma signar", run: () => useStore.getState().insertMedia?.("signature") },
  {
    id: "toc",
    label: t("Índex"), ca: "Índex",
    hint: t("Llista dels títols amb la pàgina de cadascun; s'actualitza sol"),
    icon: "toc",
    group: "Pàgina",
    keys: "index sumari continguts toc",
    run: (e) => e.chain().focus().insertContent([{ type: "toc" }, { type: "paragraph" }]).run(),
  },
  {
    id: "bib",
    label: t("Bibliografia"), ca: "Bibliografia",
    hint: t("Les fonts citades, ordenades i amb format"),
    icon: "bib",
    group: "Pàgina",
    keys: "bibliografia referencies fonts",
    run: (e) => e.chain().focus().insertContent([{ type: "bibliography" }, { type: "paragraph" }]).run(),
  },
  { id: "forma", label: t("Forma"), ca: "Forma", hint: t("Rectangle, cercle, triangle, línia… per a portades i dissenys"), icon: "shapes", group: "Pàgina", keys: "forma rectangle cercle triangle linia estrella portada disseny shape", run: () => useStore.getState().insertShape?.("rect") },
  { id: "diagram", label: t("Diagrama"), ca: "Diagrama", hint: t("Flux, UML, entitat-relació, Gantt… escrit amb text"), icon: "diagram", group: "Pàgina", keys: "diagrama mermaid flux uml classes sequencia gantt planificacio er entitat esquema", run: (e) => e.chain().focus().insertContent({ type: "codeBlock", attrs: { language: "mermaid" }, content: [{ type: "text", text: DIAGRAM_SAMPLES()[0].code }] }).run() },
  { id: "chart", label: t("Gràfic"), ca: "Gràfic", hint: t("Barres, línies o sectors a partir de dades (o d'una taula)"), icon: "chart", group: "Pàgina", keys: "grafic grafica chart barres columnes linies sectors formatge pastis anell dades estadistica", run: () => useStore.setState({ chartEdit: { pos: null } }) },
  { id: "math", label: t("Equació"), ca: "Equació", hint: t("Fórmula en LaTeX, numerada; també $x^2$ dins del text"), icon: "math", group: "Pàgina", keys: "equacio formula matematiques latex math", run: () => useStore.setState({ mathEdit: { pos: null, display: true } }) },
  { id: "capfig", label: t("Peu de figura"), ca: "Peu de figura", hint: t("«Figura 1. …» sota una imatge o un diagrama"), icon: "caption", group: "Pàgina", keys: "peu figura caption llegenda imatge numerada", run: (e) => void insertCaptionAfter(e, e.state.selection.from, "fig") },
  { id: "captbl", label: t("Peu de taula"), ca: "Peu de taula", hint: t("«Taula 1. …» sota una taula"), icon: "caption", group: "Pàgina", keys: "peu taula caption llegenda numerada", run: (e) => void insertCaptionAfter(e, e.state.selection.from, "tbl") },
  { id: "figlist", label: t("Índex de figures"), ca: "Índex de figures", hint: t("Totes les figures amb la pàgina"), icon: "toc", group: "Pàgina", keys: "index llista figures", run: (e) => e.chain().focus().insertContent({ type: "captionList", attrs: { kind: "fig" } }).run() },
  { id: "tbllist", label: t("Índex de taules"), ca: "Índex de taules", hint: t("Totes les taules amb la pàgina"), icon: "toc", group: "Pàgina", keys: "index llista taules", run: (e) => e.chain().focus().insertContent({ type: "captionList", attrs: { kind: "tbl" } }).run() },
  { id: "cols", label: t("Columnes"), ca: "Columnes", hint: t("Dues columnes de text, una al costat de l'altra"), icon: "columns", group: "Pàgina", keys: "columnes dues costat columns", run: (e) => e.chain().focus().insertColumns(2).run() },
  { id: "hr", label: t("Separador"), ca: "Separador", hint: t("Línia de pausa"), icon: "hr", group: "Pàgina", keys: "separador linia hr", run: (e) => e.chain().focus().setHorizontalRule().run() },
  { id: "salt", label: t("Salt de pàgina"), ca: "Salt de pàgina", hint: t("Comença un full nou · ⌘↵"), icon: "pagebreak", group: "Pàgina", keys: "salt pagina full", run: (e) => e.chain().focus().setPageBreak().run() },
];

export const itemById = (id: string) => INSERT_ITEMS.find((i) => i.id === id)!;

/** Tipus del bloc on hi ha el cursor, amb els mateixos identificadors que `INSERT_ITEMS`. */
export function activeBlock(e: TEditor): string {
  if (e.isActive("table")) return "taula";
  for (const l of [1, 2, 3] as const) if (e.isActive("heading", { level: l })) return `h${l}`;
  if (e.isActive("blockquote")) return "quote";
  if (e.isActive("bulletList")) return "ul";
  if (e.isActive("orderedList")) return "ol";
  if (e.isActive("codeBlock")) return "code";
  return "p";
}

/** Llegeix el text que segueix «/»: la paraula i, si n'hi ha, la mida de la taula («taula 3 4», «taula 3x4»). */
export function parseSlash(text: string): { query: string; size: TableSize | null } | null {
  const m = /^\/([\p{L}\d]{0,20})((?:[ \t]+\d{1,2}(?:[ \t]*[x×*][ \t]*|[ \t]+)?\d{0,2})?)[ \t]*$/u.exec(text);
  if (!m) return null;
  const nums = (m[2].match(/\d+/g) || []).map(Number);
  if (!nums.length) return { query: m[1], size: null };
  const clamp = (n: number, hi: number) => Math.max(1, Math.min(hi, n));
  return { query: m[1], size: { cols: clamp(nums[0], 20), rows: clamp(nums[1] ?? 3, 60) } };
}

/** `inline`: el «/» s'ha escrit a mitja línia; només hi caben els elements que van dins del text (cita, nota…). */
export function filterItems(query: string, size: TableSize | null, inline = false) {
  const q = fold(query, true, false);
  const list = (inline ? INSERT_ITEMS.filter((b) => b.inline) : INSERT_ITEMS).filter((b) => !q || fold(`${b.label} ${b.ca ?? ""} ${b.keys}`, true, false).split(/\s+/).some((w) => w.startsWith(q)) || fold(b.label, true, false).includes(q) || (!!b.ca && fold(b.ca, true, false).includes(q)));
  // Amb una mida escrita, només té sentit la taula.
  return size ? list.filter((b) => b.id === "taula") : list;
}

export const sizeLabel = (s: TableSize) =>
  `${s.cols === 1 ? t("1 columna") : t("{n} columnes", { n: s.cols })} × ${s.rows === 1 ? t("1 fila") : t("{n} files", { n: s.rows })}`;

/** Graella per triar la mida de la taula passant-hi el ratolí (com al Word).
 *  Amb el teclat és una sola parada: les fletxes canvien la mida i Enter la insereix. */
export function TablePicker({ onPick, max = { cols: 8, rows: 8 } }: { onPick: (s: TableSize) => void; max?: TableSize }) {
  const [hover, setHover] = useState<TableSize>(DEFAULT_TABLE);
  const move = (dc: number, dr: number) =>
    setHover((h) => ({ cols: Math.max(1, Math.min(max.cols, h.cols + dc)), rows: Math.max(1, Math.min(max.rows, h.rows + dr)) }));
  return (
    <div className="tpick">
      <div
        className="tpick-grid"
        role="button"
        tabIndex={0}
        aria-label={t("Taula de {size}", { size: sizeLabel(hover) })}
        aria-describedby="tpick-help"
        style={{ gridTemplateColumns: `repeat(${max.cols}, 18px)` }}
        onMouseLeave={() => setHover(DEFAULT_TABLE)}
        onKeyDown={(e) => {
          const k: Record<string, [number, number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
          if (k[e.key]) {
            e.preventDefault();
            move(...k[e.key]);
          } else if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onPick(hover);
          }
        }}
      >
        {Array.from({ length: max.rows * max.cols }, (_, i) => {
          const c = (i % max.cols) + 1;
          const r = Math.floor(i / max.cols) + 1;
          const on = c <= hover.cols && r <= hover.rows;
          return (
            <span
              key={i}
              className={`tcell ${on ? "on" : ""} ${r === 1 ? "head" : ""}`}
              onMouseEnter={() => setHover({ cols: c, rows: r })}
              onClick={() => onPick({ cols: c, rows: r })}
            />
          );
        })}
      </div>
      <span className="tpick-label" aria-live="polite">
        {sizeLabel(hover)}
      </span>
      <span id="tpick-help" hidden>
        {t("Fes servir les fletxes per canviar la mida i Enter per inserir-la.")}
      </span>
    </div>
  );
}

/** Menú visual del botó «+»: blocs de text, la graella de la taula i els elements de pàgina. */
export function InsertPanel({ onInsert, onShape }: { onInsert: (item: InsertItem, size?: TableSize) => void; onShape?: (shape: ShapeKind) => void }) {
  const table = INSERT_ITEMS.find((i) => i.id === "taula")!;
  const tile = (it: InsertItem) => (
    <button key={it.id} type="button" className="itile" onClick={() => onInsert(it)} title={it.hint}>
      <Icon name={it.icon} />
      <span>{it.label}</span>
    </button>
  );
  return (
    <div className="ipanel" role="dialog" aria-label={t("Insereix un bloc")}>
      <div className="ip-sec">{t("Text")}</div>
      <div className="ip-grid">{INSERT_ITEMS.filter((i) => i.group === "Text").map(tile)}</div>
      <div className="ip-sec">{t("Taula")}</div>
      <TablePicker onPick={(s) => onInsert(table, s)} />
      <div className="ip-sec">{t("Pàgina")}</div>
      <div className="ip-grid">{INSERT_ITEMS.filter((i) => i.group === "Pàgina" && i.id !== "taula" && i.id !== "forma").map(tile)}</div>
      {onShape && (
        <>
          <div className="ip-sec">{t("Formes")}</div>
          <div className="ip-shapes">
            {SHAPES.map((k) => (
              <button key={k} type="button" title={shapeLabel(k)} aria-label={shapeLabel(k)} onClick={() => onShape(k)}>
                <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: shapeIcon(k) }} />
              </button>
            ))}
          </div>
        </>
      )}
      <p className="ip-tip">
        {t("També pots escriure")} <kbd className="kbd">/</kbd> {t("a qualsevol línia buida.")}
      </p>
    </div>
  );
}
