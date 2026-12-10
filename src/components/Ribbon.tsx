// La cinta d'eines de sobre del document, per pestanyes (Inici, Insereix, Referències, Revisió, Disseny):
// totes les funcions a la vista, amb el nom escrit, sense haver de saber que existeixen.
import type { Editor as TEditor } from "@tiptap/core";
import { useEffect, useState } from "react";
import { t } from "../i18n";
import { ACTIONS, type ActionId } from "../lib/actions";
import { SHAPES, shapeIcon, shapeLabel } from "../lib/shapes";
import { useStore } from "../store";
import { Icon } from "./Icon";
import { itemById, TablePicker } from "./InsertMenu";

type Tab = "home" | "insert" | "refs" | "review" | "design";
const TAB_KEY = "qn.ribbon";

/** Un botó: amb el nom (`wide`) o només la icona, amb el nom i la drecera a l'indicador. */
function B({ id, editor, wide = true, label }: { id: ActionId; editor: TEditor | null; wide?: boolean; label?: string }) {
  const a = ACTIONS[id];
  const on = !!(editor && "active" in a && a.active?.(editor));
  const tip = a.keys ? `${a.label} (${a.keys})` : a.label;
  return (
    <button type="button" className={`rb-btn ${wide ? "wide" : ""} ${on ? "on" : ""}`} title={tip} aria-label={a.label} aria-pressed={"active" in a ? on : undefined} onMouseDown={(e) => e.preventDefault()} onClick={() => a.run()}>
      <Icon name={a.icon} />
      {wide && <span>{label ?? a.label}</span>}
    </button>
  );
}

const G = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="rb-group" role="group" aria-label={label}>
    <div className="rb-items">{children}</div>
  </div>
);

/** Botó que obre un desplegable (la graella de la taula, les formes). */
function Pop({ icon, label, children }: { icon: string; label: string; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="rb-pop">
      <button type="button" className={`rb-btn wide ${open ? "on" : ""}`} aria-haspopup="dialog" aria-expanded={open} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(!open)}>
        <Icon name={icon} />
        <span>{label}</span>
        <Icon name="chev" />
      </button>
      {open && (
        <>
          <div className="menu-catch" onClick={() => setOpen(false)} />
          <div className="rb-drop" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
            {children(() => setOpen(false))}
          </div>
        </>
      )}
    </span>
  );
}

const STYLES: [ActionId, string][] = [
  ["p", "Text normal"],
  ["h1", "Títol gran"],
  ["h2", "Títol"],
  ["h3", "Subtítol"],
  ["quote", "Cita destacada"],
];

export function Ribbon({ editor }: { editor: TEditor | null }) {
  const [tab, setTab] = useState<Tab>(() => {
    const v = localStorage.getItem(TAB_KEY);
    return v === "insert" || v === "refs" || v === "review" || v === "design" ? v : "home";
  });
  const [open, setOpen] = useState(() => localStorage.getItem(TAB_KEY + ".closed") !== "1");
  const [, bump] = useState(0);
  const view = useStore((s) => s.view);
  const spell = useStore((s) => s.spell.on);

  // Els botons actius (negreta, títol…) segueixen el cursor.
  useEffect(() => {
    if (!editor) return;
    const h = () => bump((n) => n + 1);
    editor.on("transaction", h);
    return () => void editor.off("transaction", h);
  }, [editor]);

  useEffect(() => {
    const h = () => setOpen((o) => (localStorage.setItem(TAB_KEY + ".closed", o ? "1" : "0"), !o));
    window.addEventListener("inkfold:ribbon-toggle", h);
    return () => window.removeEventListener("inkfold:ribbon-toggle", h);
  }, []);

  const pick = (k: Tab) => {
    if (k === tab && open) {
      setOpen(false);
      localStorage.setItem(TAB_KEY + ".closed", "1");
      return;
    }
    setTab(k);
    setOpen(true);
    localStorage.setItem(TAB_KEY, k);
    localStorage.setItem(TAB_KEY + ".closed", "0");
  };

  const tabs: [Tab, string][] = [
    ["home", t("Inici")],
    ["insert", t("Insereix")],
    ["refs", t("Referències")],
    ["review", t("Revisió")],
    ["design", t("Disseny")],
  ];
  const curStyle = editor ? (STYLES.find(([id]) => id !== "p" && ACTIONS[id].active?.(editor))?.[0] ?? "p") : "p";
  const e = editor;

  return (
    <div className={`ribbon ${open ? "" : "closed"}`}>
      <div className="rb-tabs" role="tablist" aria-label={t("Barra d'eines")}>
        {tabs.map(([k, l]) => (
          <button key={k} type="button" role="tab" className={k === tab && open ? "on" : ""} aria-selected={k === tab && open} onClick={() => pick(k)}>
            {l}
          </button>
        ))}
        <span className="grow" />
        <button type="button" className="rb-fold" title={open ? t("Amaga la barra d'eines") : t("Mostra la barra d'eines")} aria-label={open ? t("Amaga la barra d'eines") : t("Mostra la barra d'eines")} onClick={() => pick(tab)}>
          <Icon name="chev" />
        </button>
      </div>
      {open && (
        <div className="rb-tools" role="tabpanel" aria-label={tabs.find(([k]) => k === tab)?.[1]}>
          {tab === "home" && (
            <>
              <G label={t("Desfés")}>
                <B id="undo" editor={e} wide={false} />
                <B id="redo" editor={e} wide={false} />
              </G>
              <G label={t("Estil")}>
                <select
                  className="rb-select"
                  aria-label={t("Estil de paràgraf")}
                  value={curStyle}
                  onChange={(ev) => ACTIONS[ev.target.value as ActionId].run()}
                >
                  {STYLES.map(([id, l]) => (
                    <option key={id} value={id}>
                      {t(l)}
                    </option>
                  ))}
                </select>
              </G>
              <G label={t("Lletra")}>
                <B id="bold" editor={e} wide={false} />
                <B id="italic" editor={e} wide={false} />
                <B id="strike" editor={e} wide={false} />
                <B id="color" editor={e} wide={false} />
                <B id="clearFormat" editor={e} wide={false} />
              </G>
              <G label={t("Paràgraf")}>
                <B id="ul" editor={e} wide={false} />
                <B id="ol" editor={e} wide={false} />
                <B id="tasks" editor={e} wide={false} />
                <span className="rb-vr" />
                <B id="left" editor={e} wide={false} />
                <B id="center" editor={e} wide={false} />
                <B id="right" editor={e} wide={false} />
                <B id="justify" editor={e} wide={false} />
              </G>
              <G label={t("Més")}>
                <B id="fonts" editor={e} />
                <B id="formatPanel" editor={e} label={t("Format")} />
              </G>
            </>
          )}
          {tab === "insert" && (
            <>
              <G label={t("Il·lustracions")}>
                <B id="image" editor={e} />
                <Pop icon="table" label={t("Taula")}>
                  {(close) => (
                    <TablePicker
                      onPick={(s) => {
                        close();
                        if (e) itemById("taula").run(e, s);
                      }}
                    />
                  )}
                </Pop>
                <Pop icon="shapes" label={t("Forma")}>
                  {(close) => (
                    <div className="ip-shapes">
                      {SHAPES.map((k) => (
                        <button
                          key={k}
                          type="button"
                          title={shapeLabel(k)}
                          aria-label={shapeLabel(k)}
                          onClick={() => {
                            close();
                            useStore.getState().insertShape?.(k);
                          }}
                        >
                          <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: shapeIcon(k) }} />
                        </button>
                      ))}
                    </div>
                  )}
                </Pop>
                <B id="chart" editor={e} />
                <B id="diagram" editor={e} />
                <B id="math" editor={e} />
              </G>
              <G label={t("Pàgina")}>
                <B id="columns" editor={e} />
                <B id="freeNote" editor={e} label={t("Nota lliure")} />
                <B id="pageBreak" editor={e} />
                <B id="hr" editor={e} wide={false} />
              </G>
              <G label={t("Altres")}>
                <B id="signature" editor={e} />
                <B id="docLink" editor={e} label={t("Enllaç")} />
                <B id="code" editor={e} wide={false} />
              </G>
            </>
          )}
          {tab === "refs" && (
            <>
              <G label={t("Fonts")}>
                <B id="cite" editor={e} />
                <B id="findPapers" editor={e} />
                <B id="bib" editor={e} />
                <B id="footnote" editor={e} />
              </G>
              <G label={t("Figures i taules")}>
                <B id="capFig" editor={e} />
                <B id="capTbl" editor={e} />
                <B id="xref" editor={e} />
              </G>
              <G label={t("Índexs")}>
                <B id="toc" editor={e} />
                <B id="figList" editor={e} label={t("De figures")} />
                <B id="tblList" editor={e} label={t("De taules")} />
              </G>
            </>
          )}
          {tab === "review" && (
            <>
              <G label={t("Comentaris")}>
                <B id="comment" editor={e} />
                <B id="comments" editor={e} />
              </G>
              <G label={t("Canvis suggerits")}>
                <B id="acceptAll" editor={e} label={t("Accepta'ls tots")} />
                <B id="rejectAll" editor={e} label={t("Rebutja'ls tots")} />
              </G>
              <G label={t("Correcció")}>
                <B id="aiReview" editor={e} />
                <B id="aiWrite" editor={e} />
                <button type="button" className={`rb-btn wide ${spell ? "on" : ""}`} aria-pressed={spell} title={ACTIONS.spell.label} onClick={() => ACTIONS.spell.run()}>
                  <Icon name="spell" />
                  <span>{t("Corrector")}</span>
                </button>
              </G>
              <G label={t("Historial")}>
                <B id="versions" editor={e} />
              </G>
            </>
          )}
          {tab === "design" && (
            <>
              <G label={t("Vista")}>
                <button type="button" className={`rb-btn wide ${view === "flow" ? "on" : ""}`} aria-pressed={view === "flow"} onClick={() => ACTIONS.flow.run()}>
                  <Icon name="paragraph" />
                  <span>{t("Flux")}</span>
                </button>
                <button type="button" className={`rb-btn wide ${view === "page" ? "on" : ""}`} aria-pressed={view === "page"} onClick={() => ACTIONS.page.run()}>
                  <Icon name="page" />
                  <span>{t("Pàgina")}</span>
                </button>
              </G>
              <G label={t("Pàgina")}>
                <B id="pageSetup" editor={e} label={t("Marges i estils")} />
                <B id="header" editor={e} />
                <B id="footer" editor={e} />
              </G>
              <G label={t("Disseny")}>
                <B id="template" editor={e} label={t("Plantilles")} />
                <B id="fonts" editor={e} />
                <B id="aiDesign" editor={e} />
              </G>
              <G label={t("Exporta")}>
                <B id="export" editor={e} label={t("Exporta")} />
              </G>
            </>
          )}
        </div>
      )}
    </div>
  );
}
