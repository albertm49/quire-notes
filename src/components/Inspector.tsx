// Inspector: el panell dret amb pestanyes. Cada eina sobre el document hi té una pestanya,
// així la barra superior no creix quan s'afegeixen funcions.
import type { Editor as TEditor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { columnAlign, setColumnAlign, type Align } from "../editor/align";
import { t } from "../i18n";
import type { PageCfg } from "../lib/page";
import { useStore, type InspectorTab } from "../store";
import { Icon } from "./Icon";
import { activeBlock, itemById } from "./InsertMenu";
import { SelectionColors } from "./TextColor";
import { ColorField, PageSettings, useRecentColors } from "./PagePanel";
import { TEXT_COLORS } from "../editor/color";
import { VersionsTab, type VersionsCtx } from "./VersionsPanel";
import { CommentsTab } from "./CommentsTab";
import { AiTab } from "./AiTab";
import { LT_LANGS, type LtLang } from "../lib/langtool";
import { LinksTab } from "./LinksTab";
import { PropsTab } from "./PropsTab";
import type { Front } from "../lib/doc";

const TABS: [InspectorTab, string, string][] = [
  ["format", "type", t("Format")],
  ["page", "page", t("Pàgina")],
  ["ai", "sparkle", t("IA")],
  ["links", "graph", t("Connexions")],
  ["props", "props", t("Propietats")],
  ["comments", "comment", t("Comentaris")],
  ["versions", "history", t("Versions")],
];

/** Fletxes esquerra/dreta (i Inici/Fi) entre les pestanyes d'un `role="tablist"`: mouen el focus i l'activen. */
export function tabKeys(e: React.KeyboardEvent<HTMLElement>) {
  const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")];
  const i = tabs.indexOf(document.activeElement as HTMLElement);
  if (i < 0) return;
  const j = e.key === "ArrowRight" ? (i + 1) % tabs.length : e.key === "ArrowLeft" ? (i - 1 + tabs.length) % tabs.length : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : -1;
  if (j < 0) return;
  e.preventDefault();
  tabs[j].focus();
  tabs[j].click();
}

export const ALIGN_UI: [Align, string, string, string][] = [
  ["left", "alignLeft", t("Alinea a l'esquerra"), "⌘⇧L"],
  ["center", "alignCenter", t("Centra"), "⌘⇧E"],
  ["right", "alignRight", t("Alinea a la dreta"), "⌘⇧R"],
  ["justify", "alignJustify", t("Justifica"), "⌘⇧J"],
];

/** Alineació del bloc on hi ha el cursor (els blocs de dins de llistes no en tenen). */
export function currentAlign(e: TEditor): Align | null {
  const $f = e.state.selection.$from;
  if ($f.depth < 1) return null;
  const top = $f.node(1);
  if (top.type.name !== "paragraph" && top.type.name !== "heading") return null;
  return (top.attrs.textAlign as Align | null) ?? "left";
}

function hasHeaderRow(e: TEditor) {
  const $f = e.state.selection.$from;
  for (let d = $f.depth; d > 0; d--) {
    const n = $f.node(d);
    if (n.type.name === "table") return n.firstChild?.firstChild?.type.name === "tableHeader";
  }
  return false;
}

/** Amb el cursor al títol del document: el color del títol (el títol no és text amb format). */
function TitleColor({ cfg, onPage }: { cfg: PageCfg; onPage: (c: PageCfg) => void }) {
  const [recent, addRecent] = useRecentColors();
  const setView = useStore((s) => s.setView);
  // El color del títol (com el dels altres títols) es veu a la vista de pàgina, al PDF i al Word.
  const pick = (c: string) => {
    onPage({ ...cfg, tcolor: c });
    setView("page");
  };
  return (
    <div className="pset">
      <h3 className="psec">{t("Títol del document")}</h3>
      <div className="pgroup">
        <div className="cp-head">
          <span className="plabel">{t("Color del títol")}</span>
          {cfg.tcolor && (
            <button type="button" className="linkbtn" onClick={() => onPage({ ...cfg, tcolor: "" })}>
              {t("Com els altres títols")}
            </button>
          )}
        </div>
        <ColorField label={t("Color del títol")} value={cfg.tcolor || cfg.hcolor} swatches={TEXT_COLORS} recent={recent} onPick={pick} onRecent={addRecent} />
        <span className="hint">{t("Es veu a la vista de pàgina, al PDF i al Word. Per canviar el color del text, posa el cursor al text.")}</span>
      </div>
    </div>
  );
}

function FormatTab({ editor }: { editor: TEditor }) {
  const st = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      align: currentAlign(e),
      colAlign: columnAlign(e),
      block: activeBlock(e),
      table: e.isActive("table"),
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      notes: (() => {
        let n = 0;
        e.state.doc.forEach((c) => {
          if (c.type.name === "freeBox") n++;
        });
        return n;
      })(),
    }),
  });
  const view = useStore((s) => s.view);
  const c = () => editor.chain().focus();
  // Els noms surten de INSERT_ITEMS, així es diuen igual al «+», al «/», a ⌘K i a la barra flotant.
  const blocks: [string, () => void][] = [
    ["p", () => c().setParagraph().run()],
    ["h1", () => c().setHeading({ level: 1 }).run()],
    ["h2", () => c().setHeading({ level: 2 }).run()],
    ["h3", () => c().setHeading({ level: 3 }).run()],
    ["quote", () => !editor.isActive("blockquote") && itemById("quote").run(editor)],
    ["ul", () => !editor.isActive("bulletList") && itemById("ul").run(editor)],
    ["ol", () => !editor.isActive("orderedList") && itemById("ol").run(editor)],
    ["code", () => !editor.isActive("codeBlock") && itemById("code").run(editor)],
  ];

  return (
    <div className="pset">
      <h3 className="psec">{st.table ? t("Aquesta taula") : t("Aquest bloc")}</h3>
      <div className="pgroup">
        <span className="plabel" id="lblAlign">
          {st.colAlign ? t("Alineació de la columna") : t("Alineació")}
        </span>
        <div className="seg sm icons" role="group" aria-labelledby="lblAlign">
          {ALIGN_UI.filter(([a]) => !st.colAlign || a !== "justify").map(([a, ic, lbl, k]) => {
            const cur = st.colAlign ?? st.align;
            return (
              <button
                key={a}
                type="button"
                className={cur === a ? "on" : ""}
                disabled={!cur}
                title={st.colAlign ? lbl : `${lbl} (${k})`}
                aria-label={lbl}
                aria-pressed={cur === a}
                onClick={() => (st.colAlign ? setColumnAlign(editor, a) : c().setTextAlign(a).run())}
              >
                <Icon name={ic} />
              </button>
            );
          })}
        </div>
        {!st.align && !st.colAlign && <span className="hint">{t("Dins de llistes, cites i codi, el text segueix l'alineació del bloc.")}</span>}
      </div>

      {!st.table && (
      <div className="pgroup">
        <span className="plabel">{t("Tipus de bloc")}</span>
        <div className="blist" role="radiogroup" aria-label={t("Tipus de bloc")}>
          {blocks.map(([id, run]) => (
            <button key={id} type="button" role="radio" aria-checked={st.block === id} className={`bopt b-${id} ${st.block === id ? "on" : ""}`} onClick={run}>
              {itemById(id).label}
            </button>
          ))}
        </div>
      </div>
      )}

      {st.table && (
        <div className="pgroup">
          <span className="plabel">{t("Files i columnes")}</span>
          <div className="tgrid">
            <button type="button" className="btn ghost" onClick={() => c().addRowBefore().run()}>
              {t("Fila a sobre")}
            </button>
            <button type="button" className="btn ghost" onClick={() => c().addRowAfter().run()}>
              {t("Fila a sota")}
            </button>
            <button type="button" className="btn ghost" onClick={() => c().addColumnBefore().run()}>
              {t("Columna a l'esquerra")}
            </button>
            <button type="button" className="btn ghost" onClick={() => c().addColumnAfter().run()}>
              {t("Columna a la dreta")}
            </button>
            <button type="button" className="btn ghost" onClick={() => c().deleteRow().run()}>
              {t("Treu la fila")}
            </button>
            <button type="button" className="btn ghost" onClick={() => c().deleteColumn().run()}>
              {t("Treu la columna")}
            </button>
          </div>
          <label className="chk">
            <input type="checkbox" checked={editor.isActive("table") && hasHeaderRow(editor)} onChange={() => c().toggleHeaderRow().run()} /> {t("La primera fila és la capçalera (es repeteix a cada full)")}
          </label>
          <button type="button" className="btn ghost danger" onClick={() => c().deleteTable().run()}>
            {t("Elimina la taula")}
          </button>
        </div>
      )}

      <h3 className="psec">{t("El text seleccionat")}</h3>
      <div className="pgroup">
        <span className="plabel" id="lblMarks">{t("Estil (pots combinar-los)")}</span>
        <div className="toggles" role="group" aria-labelledby="lblMarks">
          <button type="button" className={st.bold ? "on" : ""} aria-pressed={st.bold} title={t("Negreta (⌘B)")} aria-label={t("Negreta (⌘B)")} onClick={() => c().toggleBold().run()}>
            <b>{t("Negreta")}</b>
          </button>
          <button type="button" className={st.italic ? "on" : ""} aria-pressed={st.italic} title={t("Cursiva (⌘I)")} aria-label={t("Cursiva (⌘I)")} onClick={() => c().toggleItalic().run()}>
            <i>{t("Cursiva")}</i>
          </button>
          <button type="button" className={st.strike ? "on" : ""} aria-pressed={st.strike} title={t("Ratllat")} aria-label={t("Ratllat")} onClick={() => c().toggleStrike().run()}>
            <s>{t("Ratllat")}</s>
          </button>
        </div>
      </div>

      <SelectionColors editor={editor} />

      <SpellSettings />

      <h3 className="psec">{t("Notes lliures")}</h3>
      <details className="pgroup howto">
        <summary className="plabel">{t("Com funcionen")}</summary>
        <p className="hint">
          {(() => {
            const [a, b] = t("A la vista Pàgina, fes {b} a qualsevol espai buit del full, marges inclosos, i escriu-hi. La nota queda ancorada al full: si el text de sota es mou, ella es queda on l'has posada.").split("{b}");
            return (
              <>
                {a}
                <b>{t("doble clic")}</b>
                {b}
              </>
            );
          })()}
        </p>
        <div className="howto-acts">
          <button type="button" className="btn ghost" onClick={() => useStore.getState().freeNoteHere?.()}>
            {t("Afegeix una nota en aquest full")}
          </button>
          {view === "page" && <span className="hint">{st.notes === 0 ? t("Cap nota encara.") : st.notes === 1 ? t("1 nota en aquest document.") : t("{n} notes en aquest document.", { n: st.notes })}</span>}
        </div>
      </details>
    </div>
  );
}

export function Inspector({
  editor,
  cfg,
  onPage,
  versions,
  title,
  front,
  onFront,
  titleActive = false,
}: {
  editor: TEditor | null;
  cfg: PageCfg;
  titleActive?: boolean;
  onPage: (c: PageCfg) => void;
  versions: VersionsCtx;
  title: string;
  front: Front;
  onFront: (patch: Partial<Front>) => void;
}) {
  const tab = useStore((s) => s.inspector);
  const setInspector = useStore((s) => s.setInspector);
  const setView = useStore((s) => s.setView);
  if (!tab) return null;
  return (
    <aside className="ctx" aria-label={t("Panell")}>
      <div className="ctx-tabs">
        <div className="ctx-tablist" role="tablist" aria-label={t("Eines del document")} onKeyDown={tabKeys}>
        {TABS.map(([id, ic, l]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            tabIndex={tab === id ? 0 : -1}
            className={`ctab ${tab === id ? "on" : ""}`}
            title={l}
            aria-label={l}
            onClick={() => {
              setInspector(id);
              if (id === "page") setView("page");
            }}
          >
            <Icon name={ic} />
            <span className="ctab-l">{l}</span>
          </button>
        ))}
        </div>
        <span className="grow" />
        <button className="hbtn" title={t("Tanca el panell (⌘⌥I)")} aria-label={t("Tanca el panell (⌘⌥I)")} onClick={() => setInspector(null)}>
          <Icon name="x" />
        </button>
      </div>
      <div className="ctx-body" role="tabpanel" aria-label={TABS.find(([id]) => id === tab)?.[2]}>
        <h2 className="ctx-h">{TABS.find(([id]) => id === tab)?.[2]}</h2>
        {tab === "format" && titleActive && <TitleColor cfg={cfg} onPage={onPage} />}
        {tab === "format" && editor && !titleActive && <FormatTab editor={editor} />}
        {tab === "page" && <PageSettings cfg={cfg} onChange={onPage} />}
        {tab === "versions" && <VersionsTab ctx={versions} />}
        {tab === "comments" && editor && <CommentsTab editor={editor} />}
        {tab === "ai" && editor && <AiTab editor={editor} cfg={cfg} onPage={onPage} title={title} />}
        {tab === "links" && <LinksTab />}
        {tab === "props" && <PropsTab front={front} onChange={onFront} />}
      </div>
    </aside>
  );
}

/** Corrector mentre escrius: activar-lo i triar l'idioma. */
function SpellSettings() {
  const spell = useStore((s) => s.spell);
  const setSpell = useStore((s) => s.setSpell);
  return (
    <>
      <h3 className="psec">{t("Corrector")}</h3>
      <div className="pgroup">
        <label className="chk">
          <input type="checkbox" checked={spell.on} onChange={(e) => setSpell({ on: e.target.checked })} /> {t("Subratlla les errades mentre escric")}
        </label>
        {spell.on && (
          <select value={spell.lang} aria-label={t("Idioma del corrector")} onChange={(e) => setSpell({ lang: e.target.value as LtLang })}>
            {(Object.keys(LT_LANGS) as LtLang[]).map((l) => (
              <option key={l} value={l}>
                {t(LT_LANGS[l])}
              </option>
            ))}
          </select>
        )}
        <span className="hint">
          {t("Fa servir LanguageTool (amb les regles de català de Softcatalà): en vermell, l'ortografia; en ocre, la gramàtica i l'estil. Fes clic a una paraula subratllada per veure'n les propostes.")}
          {spell.on ? " " + t("El text es revisa al servei gratuït de languagetool.org: surt de l'ordinador.") : " " + t("Si l'actives, el text es revisa al servei gratuït de languagetool.org.")}
        </span>
      </div>
    </>
  );
}
