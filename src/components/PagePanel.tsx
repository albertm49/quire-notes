import { useEffect, useRef, useState } from "react";
import { FontPicker } from "./FontPicker";
import { CUSTOM, HEAD_SWATCHES, normHex, TABLE_SWATCHES, TEMPLATES, TEXT_SWATCHES, TOKENS, type PageCfg, type SizeName } from "../lib/page";
import { api, errMsg } from "../lib/api";
import { CITE_STYLES, type CiteStyle } from "../lib/cite";
import { t } from "../i18n";
import { useStore } from "../store";
import { Icon } from "./Icon";

const RECENT_KEY = "inkfold.recentColors";
const loadRecent = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(v) ? v.map(normHex).filter((x): x is string => !!x).slice(0, 8) : [];
  } catch {
    return [];
  }
};

/** Colors fets servir darrerament, compartits entre la pestanya Pàgina i el color del text. */
export function useRecentColors(): [string[], (c: string) => void] {
  const [recent, setRecent] = useState(loadRecent);
  const add = (c: string) => {
    const n = normHex(c);
    if (!n) return;
    setRecent((cur) => {
      const next = [n, ...cur.filter((x) => x !== n)].slice(0, 8);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        /* ignorat */
      }
      return next;
    });
  };
  return [recent, add];
}

type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };
const IS_MAC = /Mac/i.test(navigator.userAgent);
/** A Mac, la lupa del sistema; en altres llocs, l'API del navegador si n'hi ha. Si no, el botó no surt. */
const CAN_EYEDROP = IS_MAC || "EyeDropper" in window;

export function ColorField({ label, value, swatches, recent, onPick, onRecent }: { label: string; value: string; swatches: string[]; recent: string[]; onPick: (c: string) => void; onRecent: (c: string) => void }) {
  const [hex, setHex] = useState(value.toUpperCase());
  const [editing, setEditing] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const showToast = useStore((s) => s.showToast);
  useEffect(() => {
    if (!editing) setHex(value.toUpperCase());
  }, [value, editing]);
  const bad = !normHex(hex) && hex.replace("#", "").length >= 3;

  const eyedrop = async () => {
    try {
      let picked: string | null = null;
      if (IS_MAC) picked = await api.pickScreenColor();
      else {
        const ED = (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper;
        if (!ED) return;
        picked = (await new ED().open()).sRGBHex;
      }
      const n = normHex(picked);
      if (n) {
        onPick(n);
        onRecent(n);
        showToast(t("Color agafat: {c}", { c: n.toUpperCase() }));
      }
    } catch (e) {
      // Cancel·lar (Esc) no és un error.
      if (!(e instanceof DOMException && e.name === "AbortError")) showToast(t("No s'ha pogut obrir el comptagotes: {err}", { err: errMsg(e) }), undefined, undefined, true);
    }
  };

  const sw = (c: string) => (
    <button key={c} type="button" className={`swb ${c === value ? "on" : ""}`} style={{ background: c }} title={c.toUpperCase()} aria-label={`${label}: ${c.toUpperCase()}`} onClick={() => onPick(c)} />
  );

  return (
    <>
      <div className="swrow">{swatches.map(sw)}</div>
      {recent.length > 0 && (
        <div className="swrow recents">
          <span className="hint">{t("Recents")}</span>
          {recent.map(sw)}
        </div>
      )}
      <details className="custom-color" open={value && !swatches.includes(value) && !recent.includes(value) ? true : undefined}>
        <summary>{t("Color personalitzat…")}</summary>
      <div className="swrow">
        <input
          ref={picker}
          type="color"
          value={value || "#2c2721"}
          title={t("Obre el selector de color")}
          aria-label={t("{label}: selector", { label })}
          onChange={(e) => onPick(e.target.value)}
          onBlur={(e) => onRecent(e.target.value)}
        />
        <input
          type="text"
          className={`hexin ${bad ? "bad" : ""}`}
          value={hex}
          maxLength={7}
          spellCheck={false}
          aria-label={t("{label} en hexadecimal", { label })}
          aria-invalid={bad}
          onFocus={() => setEditing(true)}
          onChange={(e) => {
            setHex(e.target.value);
            const n = normHex(e.target.value);
            if (n) onPick(n);
          }}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          onBlur={() => {
            const n = normHex(hex);
            if (n) onRecent(n);
            setEditing(false);
            setHex(value.toUpperCase());
          }}
        />
        {CAN_EYEDROP && (
          <button type="button" className="eyed" title={t("Comptagotes: agafa un color de qualsevol lloc de la pantalla")} aria-label={t("Comptagotes")} onClick={eyedrop}>
            <Icon name="eyedrop" />
          </button>
        )}
      </div>
      {bad && <span className="hint err">{t("Escriu sis xifres hexadecimals, p. ex. #47705F")}</span>}
      </details>
    </>
  );
}

/** Resum en paraules del que aplica la plantilla actual. */
function describe(c: PageCfg) {
  const parts = [`${t(c.size)} ${c.orient === "v" ? t("vertical") : t("horitzontal")}`, `${c.font} ${String(c.pt).replace(".", ",")} pt`];
  if (c.hfont !== c.font) parts.push(t("títols en {font}", { font: c.hfont }));
  if (c.hnum) parts.push(t("títols numerats"));
  const f = c.footer.trim();
  parts.push(f ? t("peu «{f}»", { f: f.replace(/\{(pàgina|n)\}/g, "n").replace(/\{(total|N)\}/g, "N").replace(/\{(títol|title)\}/g, t("títol")) }) : t("sense peu"));
  return parts.join(" · ");
}

/** Camp numèric que no perd el focus mentre escrius i només aplica valors dins del rang. */
function NumField({ value, min, max, step, label, onValid }: { value: number; min: number; max: number; step: number; label: string; onValid: (v: number) => void }) {
  const [v, setV] = useState(String(value));
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setV(String(value));
  }, [value, editing]);
  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={v}
      aria-label={label}
      onFocus={() => setEditing(true)}
      onBlur={() => setEditing(false)}
      onChange={(e) => {
        setV(e.target.value);
        const n = parseFloat(e.target.value.replace(",", "."));
        if (Number.isFinite(n) && n >= min && n <= max) onValid(n);
      }}
    />
  );
}

/** Pestanya «Pàgina» de l'inspector: estils del full del document obert. */
function TplThumb({ t }: { t: Omit<PageCfg, "tpl"> }) {
  const k = 0.25;
  const pad = `${t.m.t * k}px ${t.m.r * k}px ${t.m.b * k}px ${t.m.l * k}px`;
  const gap = Math.round((t.lh - 1) * 6 + 3);
  return (
    <span className="tpl-thumb" style={{ padding: pad }} aria-hidden="true">
      {t.header && <i className="tt-hf" style={{ top: t.m.t * k * 0.4, left: t.m.l * k, right: t.m.r * k }} />}
      <b style={{ background: t.hcolor }} />
      <span className="tt-lines" style={{ gap }}>
        {[100, 92, 97, 60, 95, 88].map((w, i) => (
          <i key={i} style={{ width: `${w}%` }} />
        ))}
      </span>
      {t.footer && <i className="tt-hf" style={{ bottom: t.m.b * k * 0.4, left: t.m.l * k, right: t.m.r * k, width: "auto" }} />}
    </span>
  );
}

export function PageSettings({ cfg, onChange }: { cfg: PageCfg; onChange: (c: PageCfg) => void }) {
  const [lastField, setLastField] = useState<"header" | "footer">("footer");
  const headRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const h = (e: Event) => {
      const el = (e as CustomEvent<string>).detail === "header" ? headRef.current : footRef.current;
      el?.scrollIntoView({ block: "center" });
      el?.focus();
      el?.select();
    };
    window.addEventListener("inkfold:edit-hf", h);
    return () => window.removeEventListener("inkfold:edit-hf", h);
  }, []);
  const footRef = useRef<HTMLInputElement>(null);
  /** Afegeix un codi al camp on s'era, a la posició del cursor. */
  const addToken = (tok: string) => {
    const key = lastField;
    const el = key === "header" ? headRef.current : footRef.current;
    const cur = cfg[key];
    const at = el && document.activeElement === el ? (el.selectionStart ?? cur.length) : cur.length;
    const sep = at > 0 && !/\s$/.test(cur.slice(0, at)) ? " " : "";
    set({ [key]: cur.slice(0, at) + sep + tok + cur.slice(at) } as Partial<PageCfg>);
    requestAnimationFrame(() => el?.focus());
  };
  const [recent, addRecent] = useRecentColors();
  const set = (patch: Partial<PageCfg>) => onChange({ ...cfg, ...patch, tpl: CUSTOM });
  const seg = <K extends keyof PageCfg>(key: K, items: [PageCfg[K], string][]) => (
    <div className="seg sm">
      {items.map(([v, l]) => (
        <button key={String(v)} type="button" className={cfg[key] === v ? "on" : ""} onClick={() => set({ [key]: v } as Partial<PageCfg>)}>
          {l}
        </button>
      ))}
    </div>
  );
  const margin = (k: keyof PageCfg["m"], v: string) => {
    const n = Math.round(parseFloat(v));
    if (n >= 5 && n <= 60) set({ m: { ...cfg.m, [k]: n } });
  };
  const preset = [13, 25, 35].find((v) => cfg.m.t === v && cfg.m.b === v && cfg.m.l === v && cfg.m.r === v);

  return (
      <div className="pset">
        <div className="pgroup lead">
          <span className="plabel" id="lblTpl">
            {t("Plantilla")}
          </span>
          <div className="tpl-cards" role="radiogroup" aria-labelledby="lblTpl">
            {Object.entries(TEMPLATES).map(([name, tp]) => (
              <button
                key={name}
                type="button"
                role="radio"
                aria-checked={cfg.tpl === name}
                className={`tpl-card ${cfg.tpl === name ? "on" : ""}`}
                onClick={() => onChange({ ...structuredClone(tp), tpl: name })}
              >
                <TplThumb t={tp} />
                <span>{t(name)}</span>
              </button>
            ))}
          </div>
          <span className="hint">
            {cfg.tpl === CUSTOM ? <b>{t("Personalitzada")} · </b> : null}
            {describe(cfg)}
          </span>
        </div>

        <div className="pgroup">
          <span className="plabel">{t("Mida i orientació")}</span>
          <div className="two">
            {seg("size", (["A4", "Carta", "A5"] as SizeName[]).map((s) => [s, t(s)]))}
            {seg("orient", [
              ["v", t("Vertical")],
              ["h", t("Horitzontal")],
            ])}
          </div>
        </div>

        <div className="pgroup">
          <span className="plabel">{t("Marges en mil·límetres")}</span>
          <div className="seg sm">
            {(
              [
                ["Estrets", 13],
                ["Normals", 25],
                ["Amples", 35],
              ] as const
            ).map(([n, v]) => (
              <button key={n} type="button" className={preset === v ? "on" : ""} onClick={() => set({ m: { t: v, b: v, l: v, r: v } })}>
                {t(n)}
              </button>
            ))}
          </div>
          <div className="mgrid">
            {(
              [
                ["t", t("Superior"), t("Marge superior")],
                ["b", t("Inferior"), t("Marge inferior")],
                ["l", t("Esquerre"), t("Marge esquerre")],
                ["r", t("Dret"), t("Marge dret")],
              ] as const
            ).map(([k, n, al]) => (
              <label key={k}>
                {n}
                <NumField value={cfg.m[k]} min={5} max={100} step={1} label={al} onValid={(v) => margin(k, String(v))} />
              </label>
            ))}
          </div>
          <label className="chk">
            <input type="checkbox" checked={cfg.guides} onChange={(e) => set({ guides: e.target.checked })} /> {t("Mostra la guia dels marges")}
          </label>
        </div>

        <div className="pgroup">
          <span className="plabel">{t("Columnes del text")}</span>
          <div className="seg sm" role="group" aria-label={t("Columnes del text")}>
            {[1, 2, 3].map((n) => (
              <button key={n} type="button" className={cfg.cols === n ? "on" : ""} aria-pressed={cfg.cols === n} onClick={() => set({ cols: n })}>
                {n === 1 ? t("Una") : n === 2 ? t("Dues") : t("Tres")}
              </button>
            ))}
          </div>
          {cfg.cols > 1 && (
            <label className="chk">
              {t("Espai entre columnes")}
              <NumField value={cfg.cgap} min={2} max={20} step={1} label={t("Espai entre columnes en mil·límetres")} onValid={(v) => set({ cgap: v })} />
              mm
            </label>
          )}
          <span className="hint">{cfg.cols > 1 ? t("Com un diari: quan una columna s'omple, el text continua a la següent i després al full següent.") : t("Per posar només un tros a dues columnes, insereix el bloc «Columnes» des del +.")}</span>
        </div>

        <div className="pgroup">
          <span className="plabel">{t("Capçalera i peu")}</span>
          <label className="field-l" htmlFor="pHead">
            {t("Capçalera")}
          </label>
          <input id="pHead" ref={headRef} type="text" spellCheck={false} value={cfg.header} placeholder={t("Buida: sense capçalera")} onFocus={() => setLastField("header")} onChange={(e) => set({ header: e.target.value })} />
          <label className="field-l" htmlFor="pFoot">
            {t("Peu de pàgina")}
          </label>
          <input id="pFoot" ref={footRef} type="text" spellCheck={false} value={cfg.footer} placeholder={t("Buit: sense peu")} onFocus={() => setLastField("footer")} onChange={(e) => set({ footer: e.target.value })} />
          <div className="chips" role="group" aria-label={lastField === "header" ? t("Afegeix a la capçalera") : t("Afegeix al peu")}>
            {(
              [
                [TOKENS.page, "Número de pàgina"],
                [TOKENS.total, "Total de pàgines"],
                [TOKENS.title, "Títol"],
              ] as const
            ).map(([tok, l]) => (
              <button key={tok} type="button" className="chip" onMouseDown={(e) => e.preventDefault()} onClick={() => addToken(tok)}>
                <Icon name="plus" />
                {t(l)}
              </button>
            ))}
          </div>
          <span className="hint">{lastField === "header" ? t("S'afegeix a la capçalera (el camp on eres per última vegada).") : t("S'afegeix al peu (el camp on eres per última vegada).")}</span>
          <label className="chk">
            <input type="checkbox" checked={cfg.firstNoHeader} onChange={(e) => set({ firstNoHeader: e.target.checked })} /> {t("Sense capçalera a la primera pàgina")}
          </label>
          <label className="chk">
            <input type="checkbox" checked={cfg.showTitle} onChange={(e) => set({ showTitle: e.target.checked })} /> {t("Títol del document a dalt de la primera pàgina")}
          </label>
        </div>

        <div className="pgroup">
          <span className="plabel">{t("Text")}</span>
          <FontPicker value={cfg.font} label={t("Tipografia del text")} onChange={(font) => set({ font })} />
          <div className="two">
            <label className="chk">
              {t("Mida")}
              <NumField value={cfg.pt} min={8} max={16} step={0.5} label={t("Mida del text en punts")} onValid={(v) => set({ pt: v })} />
              pt
            </label>
            <select value={String(cfg.lh)} aria-label={t("Interlineat")} onChange={(e) => set({ lh: parseFloat(e.target.value) })}>
              {[...new Set([1.15, 1.3, 1.45, 1.5, 1.55, 1.8, 2, cfg.lh])].sort((a, b) => a - b).map((v) => (
                <option key={v} value={String(v)}>
                  {t("Interlineat {v}", { v: String(v).replace(".", ",") })}
                </option>
              ))}
            </select>
          </div>
          <ColorField label={t("Color del text")} value={cfg.color} swatches={TEXT_SWATCHES} recent={recent} onPick={(c) => set({ color: c })} onRecent={addRecent} />
        </div>

        <div className="pgroup">
          <span className="plabel">{t("Títols")}</span>
          <FontPicker value={cfg.hfont} label={t("Tipografia dels títols")} onChange={(hfont) => set({ hfont })} />
          <ColorField label={t("Color dels títols")} value={cfg.hcolor} swatches={HEAD_SWATCHES} recent={recent} onPick={(c) => set({ hcolor: c })} onRecent={addRecent} />
          <div className="cp-head">
            <span className="plabel">{t("Color del títol del document")}</span>
            {cfg.tcolor && (
              <button type="button" className="linkbtn" onClick={() => set({ tcolor: "" })}>
                {t("Com els altres títols")}
              </button>
            )}
          </div>
          <ColorField label={t("Color del títol del document")} value={cfg.tcolor || cfg.hcolor} swatches={HEAD_SWATCHES} recent={recent} onPick={(c) => set({ tcolor: c })} onRecent={addRecent} />
          <label className="chk">
            <input type="checkbox" checked={cfg.hnum} onChange={(e) => set({ hnum: e.target.checked })} /> {t("Numera els títols (1, 1.1…)")}
          </label>
        </div>

        <div className="pgroup">
          <span className="plabel">{t("Taules")}</span>
          <ColorField label={t("Fons de la capçalera")} value={cfg.thbg} swatches={TABLE_SWATCHES} recent={recent} onPick={(c) => set({ thbg: c })} onRecent={addRecent} />
        </div>

        <div className="pgroup">
          <span className="plabel">{t("Cites")}</span>
          <select value={cfg.cite} aria-label={t("Estil de les cites")} onChange={(e) => onChange({ ...cfg, cite: e.target.value as PageCfg["cite"] })}>
            {(Object.keys(CITE_STYLES) as CiteStyle[]).map((k) => (
              <option key={k} value={k}>
                {t(CITE_STYLES[k])}
              </option>
            ))}
          </select>
        </div>

        <p className="disclaim">{t("Aquests estils són del document i es guarden a les seves metadades. Es veuen a la vista de pàgina i surten iguals al PDF. La vista Flux és per escriure sense pensar en el format.")}</p>
      </div>
  );
}
