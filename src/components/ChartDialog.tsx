// Crear o editar un gràfic a partir de dades: tipus, títols i una graella (s'hi pot enganxar una taula
// d'Excel, Numbers o Google Sheets), amb la vista prèvia en directe. Si el cursor és dins d'una taula del
// document, el gràfic nou en surt ja omplert i es posa just a sota.
import { useMemo, useRef, useState } from "react";
import type { Node as PMNode } from "@tiptap/pm/model";
import { t } from "../i18n";
import { CHART_COLORS, CHART_TYPES, MAX_SERIES, chartToText, parseChart, parseNum, renderChart, sampleChart, type ChartSpec, type ChartType } from "../lib/chart";
import { useStore } from "../store";
import { Dialog } from "./Dialog";
import { Icon } from "./Icon";

export type ChartEdit = { pos: number | null };

type Grid = { type: ChartType; title: string; x: string; y: string; head: string[]; rows: string[][] };

const TYPE_LABEL: Record<ChartType, string> = { bar: "Barres", hbar: "Barres horitzontals", line: "Línies", pie: "Sectors", donut: "Anell" };
const TYPE_ICON: Record<ChartType, string> = {
  bar: '<path d="M5 20V11M10 20V5M15 20v-6M20 20V8"/>',
  hbar: '<path d="M4 5h10M4 10h16M4 15h7M4 20h12"/>',
  line: '<path d="m4 17 5-6 4 3 7-8"/>',
  pie: '<path d="M12 3a9 9 0 1 0 9 9h-9Z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15Z"/>',
  donut: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/><path d="M12 3.5v5M20.5 12h-5"/>',
};

const fromSpec = (s: ChartSpec): Grid => ({
  type: s.type,
  title: s.title,
  x: s.x,
  y: s.y,
  head: s.series.map((x) => x.name),
  rows: s.labels.map((l, i) => [l, ...s.series.map((x) => (x.values[i] == null ? "" : String(x.values[i]).replace(".", t(",|decimal"))))]),
});

const toSpec = (g: Grid): ChartSpec => ({
  type: g.type,
  title: g.title,
  x: g.x,
  y: g.y,
  labels: g.rows.map((r) => r[0]),
  series: g.head.map((name, c) => ({ name, values: g.rows.map((r) => parseNum(r[c + 1] ?? "")) })),
});

/** Les files d'una taula del document (text de cada cel·la). */
const tableRows = (tbl: PMNode): string[][] => {
  const rows: string[][] = [];
  tbl.forEach((row) => {
    const r: string[] = [];
    row.forEach((cell) => r.push(cell.textContent.trim()));
    rows.push(r);
  });
  return rows;
};

/** Una graella a partir de files de text (una taula enganxada o del document). */
function gridFromRows(rows: string[][], base: Grid): Grid | null {
  const spec = parseChart(rows.map((r) => r.map((c) => c.replace(/\t/g, " ")).join("\t")).join("\n"));
  if ("error" in spec) return null;
  return { ...fromSpec(spec), type: base.type, title: base.title, y: base.y, x: base.x || (rows[0] && parseNum(rows[0][1] ?? "") == null ? rows[0][0] : "") };
}

export function ChartDialog({ edit, onClose }: { edit: ChartEdit; onClose: () => void }) {
  const editor = useStore((s) => s.editor);
  const node = edit.pos != null ? editor?.state.doc.nodeAt(edit.pos) : null;
  const isChart = node?.type.name === "codeBlock";

  // Si el cursor és dins d'una taula, el gràfic nou en fa servir les dades.
  const fromTable = useMemo(() => {
    if (isChart || !editor) return null;
    const { $from } = editor.state.selection;
    for (let d = $from.depth; d > 0; d--) {
      if ($from.node(d).type.name === "table") return { node: $from.node(d), end: $from.after(d) };
    }
    return null;
  }, [editor, isChart]);

  const [g, setG] = useState<Grid>(() => {
    if (isChart) {
      const s = parseChart(node!.textContent);
      if (!("error" in s)) return fromSpec(s);
    }
    const sample = fromSpec(sampleChart());
    if (fromTable) {
      const tg = gridFromRows(tableRows(fromTable.node), { ...sample, title: "", x: "", y: "" });
      if (tg) return { ...tg, type: tg.head.length > 1 ? "bar" : tg.type };
    }
    return sample;
  });
  const [note, setNote] = useState(fromTable && !isChart ? t("Les dades surten de la taula on tenies el cursor.") : "");
  const gridRef = useRef<HTMLTableElement>(null);

  const spec = toSpec(g);
  const text = chartToText(spec);
  const preview = useMemo(() => renderChart(text, 560), [text]);
  const isPie = g.type === "pie" || g.type === "donut";

  const set = (p: Partial<Grid>) => setG((o) => ({ ...o, ...p }));
  const setCell = (r: number, c: number, v: string) => setG((o) => ({ ...o, rows: o.rows.map((row, i) => (i === r ? row.map((x, j) => (j === c ? v : x)) : row)) }));
  const setHead = (c: number, v: string) => setG((o) => ({ ...o, head: o.head.map((x, j) => (j === c ? v : x)) }));
  const addRow = () => setG((o) => ({ ...o, rows: [...o.rows, ["", ...o.head.map(() => "")]] }));
  const delRow = (r: number) => setG((o) => ({ ...o, rows: o.rows.length > 1 ? o.rows.filter((_, i) => i !== r) : o.rows }));
  const addSeries = () => setG((o) => (o.head.length >= MAX_SERIES ? o : { ...o, head: [...o.head, t("Sèrie {n}", { n: o.head.length + 1 })], rows: o.rows.map((r) => [...r, ""]) }));
  const delSeries = (c: number) => setG((o) => (o.head.length > 1 ? { ...o, head: o.head.filter((_, j) => j !== c), rows: o.rows.map((r) => r.filter((_, j) => j !== c + 1)) } : o));

  const focusCell = (r: number, c: number) => requestAnimationFrame(() => gridRef.current?.querySelector<HTMLInputElement>(`[data-r="${r}"][data-c="${c}"]`)?.focus());

  // Enganxar una taula (tabuladors o salts de línia): substitueix totes les dades.
  const onPaste = (e: React.ClipboardEvent) => {
    const txt = e.clipboardData.getData("text/plain");
    if (!/[\t\n]/.test(txt.trim())) return;
    const sep = txt.includes("\t") ? "\t" : txt.includes(";") ? ";" : ",";
    const rows = txt.trim().split(/\r?\n/).map((l) => l.split(sep).map((c) => c.trim()));
    const ng = gridFromRows(rows, g);
    if (!ng) return;
    e.preventDefault();
    if (ng.head.length > MAX_SERIES) {
      ng.head = ng.head.slice(0, MAX_SERIES);
      ng.rows = ng.rows.map((r) => r.slice(0, MAX_SERIES + 1));
    }
    setG(ng);
    setNote(t("S'han enganxat {n} files.", { n: ng.rows.length }));
  };

  const cellKeys = (e: React.KeyboardEvent<HTMLInputElement>, r: number, c: number) => {
    if (e.key !== "Enter" || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    if (r === g.rows.length - 1) addRow();
    focusCell(r + 1, c);
  };

  const save = () => {
    if (!editor) return onClose();
    const { state } = editor;
    const block = state.schema.nodes.codeBlock.create({ language: "chart" }, state.schema.text(text));
    if (isChart && edit.pos != null) {
      editor.view.dispatch(state.tr.replaceWith(edit.pos, edit.pos + node!.nodeSize, block));
      editor.commands.focus();
    } else if (fromTable) {
      editor.chain().focus().insertContentAt(fromTable.end, [block.toJSON(), { type: "paragraph" }]).run();
    } else {
      editor.chain().focus().insertContent([block.toJSON(), { type: "paragraph" }]).run();
    }
    onClose();
  };

  const remove = () => {
    if (editor && isChart && edit.pos != null) editor.chain().focus().deleteRange({ from: edit.pos, to: edit.pos + node!.nodeSize }).run();
    onClose();
  };

  return (
    <Dialog className="modal chart-dlg" labelledBy="chartTitle" onClose={onClose}>
      <button className="xbtn" title={t("Tanca")} aria-label={t("Tanca")} onClick={onClose}>
        <Icon name="x" />
      </button>
      <h2 id="chartTitle">{isChart ? t("Edita el gràfic") : t("Gràfic nou")}</h2>
      <div className="chart-types" role="radiogroup" aria-label={t("Tipus de gràfic")}>
        {CHART_TYPES.map((ty) => (
          <button key={ty} role="radio" aria-checked={g.type === ty} className={g.type === ty ? "on" : ""} onClick={() => set({ type: ty })}>
            <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: TYPE_ICON[ty] }} />
            <span>{t(TYPE_LABEL[ty])}</span>
          </button>
        ))}
      </div>
      <div className="chart-body">
        <div className="chart-data">
          <div className="chart-fields">
            <label>
              <span>{t("Títol|gràfic")}</span>
              <input value={g.title} onChange={(e) => set({ title: e.target.value })} placeholder={t("Opcional")} />
            </label>
            {!isPie && (
              <label>
                <span>{t("Nom de l'eix dels valors")}</span>
                <input value={g.y} onChange={(e) => set({ y: e.target.value })} placeholder={t("Opcional")} />
              </label>
            )}
          </div>
          <div className="chart-grid-wrap" onPaste={onPaste}>
            <table className="chart-grid" ref={gridRef}>
              <thead>
                <tr>
                  <th>
                    <input value={g.x} onChange={(e) => set({ x: e.target.value })} placeholder={t("Categoria")} aria-label={t("Nom de les categories")} />
                  </th>
                  {g.head.map((h, c) => (
                    <th key={c} className={isPie && c > 0 ? "off" : ""}>
                      <span className="chart-sw" style={{ background: isPie ? "#999" : CHART_COLORS[c] }} aria-hidden="true" />
                      <input value={h} onChange={(e) => setHead(c, e.target.value)} aria-label={t("Nom de la sèrie {n}", { n: c + 1 })} />
                      {g.head.length > 1 && (
                        <button className="chart-del" title={t("Treu la sèrie")} aria-label={t("Treu la sèrie")} onClick={() => delSeries(c)}>
                          <Icon name="x" />
                        </button>
                      )}
                    </th>
                  ))}
                  <th className="chart-add-col">
                    {g.head.length < MAX_SERIES && (
                      <button className="btn ghost sm" onClick={addSeries} title={t("Afegeix una sèrie (una columna de valors)")}>
                        + {t("Sèrie")}
                      </button>
                    )}
                  </th>
                </tr>
              </thead>
              <tbody>
                {g.rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((v, c) => (
                      <td key={c} className={(c > 0 ? "num" : "") + (isPie && c > 1 ? " off" : "") + (c > 0 && v.trim() && parseNum(v) == null ? " bad" : "")}>
                        <input
                          value={v}
                          data-r={r}
                          data-c={c}
                          inputMode={c > 0 ? "decimal" : undefined}
                          onChange={(e) => setCell(r, c, e.target.value)}
                          onKeyDown={(e) => cellKeys(e, r, c)}
                          aria-label={c === 0 ? t("Categoria {n}", { n: r + 1 }) : `${row[0] || t("Categoria {n}", { n: r + 1 })} · ${g.head[c - 1]}`}
                        />
                      </td>
                    ))}
                    <td className="chart-row-del">
                      {g.rows.length > 1 && (
                        <button className="chart-del" title={t("Treu la fila")} aria-label={t("Treu la fila")} onClick={() => delRow(r)}>
                          <Icon name="x" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button className="btn ghost sm chart-add-row" onClick={() => (addRow(), focusCell(g.rows.length, 0))}>
              + {t("Fila")}
            </button>
          </div>
          <p className="hint">
            {note || t("Pots enganxar-hi una taula d'Excel, Numbers o Google Sheets. Intro passa a la fila següent.")}
            {isPie && g.head.length > 1 && " " + t("Els sectors només fan servir la primera sèrie.")}
          </p>
        </div>
        <div className="chart-preview" aria-live="polite">
          {"svg" in preview ? <div dangerouslySetInnerHTML={{ __html: preview.svg }} /> : <p className="hint error">{preview.error}</p>}
        </div>
      </div>
      <div className="math-foot">
        <span className="hint">{t("Per numerar-lo, afegeix-hi un peu de figura.")}</span>
        <span className="grow" />
        {isChart && (
          <button className="btn ghost danger" onClick={remove}>
            {t("Elimina")}
          </button>
        )}
        <button className="btn ghost" onClick={onClose}>
          {t("Cancel·la")}
        </button>
        <button className="btn" onClick={save} disabled={!("svg" in preview)}>
          {isChart ? t("Desa") : t("Insereix")}
        </button>
      </div>
    </Dialog>
  );
}
