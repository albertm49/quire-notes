// Estils de pàgina d'un document i motor de paginació.
// Els estils viuen al frontmatter (`page:`). La paginació és una funció pura sobre
// les alçades dels blocs: la fan servir igual la vista de pàgina i l'exportació a PDF/HTML,
// perquè el que veus a pantalla sigui exactament el que surt.

import { t } from "../i18n";
import { BUILTIN, isFontName } from "./fonts";

export const MM = 96 / 25.4;
export const PT = 96 / 72;
/** Espai entre fulls a la vista de pàgina, en px. */
export const GAP = 28;

export const SIZES = { A4: [210, 297], Carta: [216, 279], A5: [148, 210] } as const;
export type SizeName = keyof typeof SIZES;

/** Tipografies incloses → pila CSS (la llista completa i les importades són a `fonts.ts`). */
export const FONTS: Record<string, string> = Object.fromEntries(BUILTIN.map((f) => [f.name, f.stack]));

export type Margins = { t: number; b: number; l: number; r: number };
export type PageCfg = {
  tpl: string;
  size: SizeName;
  orient: "v" | "h";
  m: Margins;
  guides: boolean;
  header: string;
  footer: string;
  firstNoHeader: boolean;
  font: string;
  pt: number;
  lh: number;
  color: string;
  hfont: string;
  hcolor: string;
  /** Color del títol del document; buit = el dels títols. */
  tcolor: string;
  hnum: boolean;
  /** Fons de la fila de capçalera de les taules (el text hi agafa el color que es llegeix millor). */
  thbg: string;
  /** Estil de les cites bibliogràfiques: autor i any (APA), numèric o Chicago (autor i any, sense coma). */
  cite: "apa" | "num" | "chicago" | "vancouver";
  /** Columnes de diari: el text passa sol d'una columna a la següent i al full següent. */
  cols: number;
  /** Espai entre columnes, en mm. */
  cgap: number;
  /** El títol del document surt a dalt de la primera pàgina. Sense, la primera pàgina pot ser una portada dissenyada. */
  showTitle: boolean;
};

const BASE = { size: "A4" as SizeName, orient: "v" as const, firstNoHeader: true, tcolor: "", color: "#2c2721", thbg: "#f4efe6", guides: false, cite: "apa" as const, cols: 1, cgap: 6, showTitle: true };

export const TEMPLATES: Record<string, Omit<PageCfg, "tpl">> = {
  Informe: { ...BASE, font: "Literata", pt: 11, lh: 1.5, hfont: "Instrument Sans", hcolor: "#47705f", header: "{títol}", footer: "Pàgina {pàgina} de {total}", m: { t: 25, b: 22, l: 25, r: 25 }, hnum: true },
  Carta: { ...BASE, font: "Source Serif 4", pt: 12, lh: 1.45, hfont: "Source Serif 4", hcolor: "#2c2721", header: "", footer: "", m: { t: 30, b: 30, l: 30, r: 30 }, hnum: false },
  "Acta de reunió": { ...BASE, font: "IBM Plex Sans", pt: 10.5, lh: 1.45, hfont: "IBM Plex Sans", hcolor: "#5f7896", header: "Acta · {títol}", footer: "{pàgina}/{total}", m: { t: 20, b: 20, l: 22, r: 22 }, hnum: false },
  "Treball acadèmic": { ...BASE, font: "Source Serif 4", pt: 12, lh: 1.8, hfont: "Source Serif 4", hcolor: "#2c2721", header: "{títol}", footer: "{pàgina}", m: { t: 25, b: 25, l: 30, r: 25 }, hnum: true },
};
export const CUSTOM = "Personalitzada";

export const DEFAULT_PAGE: PageCfg = {
  ...BASE,
  tpl: CUSTOM,
  font: "Literata",
  pt: 11.5,
  lh: 1.55,
  hfont: "Literata",
  hcolor: "#2c2721",
  header: "{títol}",
  footer: "{pàgina}",
  m: { t: 25, b: 25, l: 25, r: 25 },
  hnum: false,
};

export const TABLE_SWATCHES = ["#f4efe6", "#e4ece7", "#e3e9f1", "#b5132f", "#47705f", "#2c2721"];
/** Color del text sobre un fons: fosc o blanc, el que es llegeixi millor. */
export function inkOn(bg: string): string {
  const h = normHex(bg) ?? "#ffffff";
  const ch = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const L = 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  return (1.05 / (L + 0.05)) >= ((L + 0.05) / (0.0318 + 0.05)) ? "#ffffff" : "#2c2721";
}
export const TEXT_SWATCHES = ["#2c2721", "#1f2a37", "#33402f", "#4a2f2a"];
export const HEAD_SWATCHES = ["#2c2721", "#47705f", "#b5873a", "#b06c62", "#5f7896", "#8a6e93"];

/** Accepta `#47705F`, `47705f` o l'abreujat `#476`. Retorna `#rrggbb` en minúscules o null. */
export function normHex(v: unknown): string | null {
  let s = String(v ?? "").trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(s)) s = s.split("").map((c) => c + c).join("");
  return /^[0-9a-f]{6}$/i.test(s) ? "#" + s.toLowerCase() : null;
}

const num = (v: unknown, lo: number, hi: number, d: number) => {
  const n = typeof v === "number" ? v : parseFloat(String(v));
  return Number.isFinite(n) && n >= lo && n <= hi ? n : d;
};
const str = (v: unknown, d: string) => (typeof v === "string" ? v : d);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);

/** Llegeix `page:` del frontmatter tolerant valors absents o mal escrits a mà. */
export function readPage(raw: unknown): PageCfg {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const tpl = str(r.tpl, CUSTOM);
  const base: PageCfg = TEMPLATES[tpl] ? { ...TEMPLATES[tpl], tpl } : { ...DEFAULT_PAGE, tpl: CUSTOM };
  const m = r.m && typeof r.m === "object" ? (r.m as Record<string, unknown>) : {};
  return {
    tpl: base.tpl,
    size: (Object.keys(SIZES) as SizeName[]).includes(r.size as SizeName) ? (r.size as SizeName) : base.size,
    orient: r.orient === "h" || r.orient === "v" ? r.orient : base.orient,
    m: { t: num(m.t, 5, 100, base.m.t), b: num(m.b, 5, 100, base.m.b), l: num(m.l, 5, 100, base.m.l), r: num(m.r, 5, 100, base.m.r) },
    guides: bool(r.guides, base.guides),
    // Els textos de les plantilles («Pàgina {pàgina} de {total}») surten en l'idioma de l'app si el document no n'ha triat cap.
    header: str(r.header, base.header && t(base.header)),
    footer: str(r.footer, base.footer && t(base.footer)),
    firstNoHeader: bool(r.firstNoHeader, base.firstNoHeader),
    // Una tipografia importada (Google Fonts) pot no estar carregada encara: es manté si el nom és vàlid.
    font: FONTS[str(r.font, "")] || isFontName(r.font) ? (r.font as string) : base.font,
    pt: num(r.pt, 6, 24, base.pt),
    lh: num(r.lh, 1, 3, base.lh),
    color: normHex(r.color) ?? base.color,
    hfont: FONTS[str(r.hfont, "")] || isFontName(r.hfont) ? (r.hfont as string) : base.hfont,
    hcolor: normHex(r.hcolor) ?? base.hcolor,
    tcolor: normHex(r.tcolor) ?? base.tcolor,
    hnum: bool(r.hnum, base.hnum),
    thbg: normHex(r.thbg) ?? base.thbg,
    cite: r.cite === "num" || r.cite === "apa" || r.cite === "chicago" || r.cite === "vancouver" ? r.cite : base.cite,
    cols: Math.round(num(r.cols, 1, 3, base.cols)),
    cgap: num(r.cgap, 2, 20, base.cgap),
    showTitle: bool(r.showTitle, base.showTitle),
  };
}

/** Mida del full en px, tenint en compte l'orientació. */
export function pageBox(p: PageCfg) {
  let [w, h] = SIZES[p.size] as readonly [number, number];
  if (p.orient === "h") [w, h] = [h, w];
  const W = w * MM;
  const H = h * MM;
  const m = { t: p.m.t * MM, b: p.m.b * MM, l: p.m.l * MM, r: p.m.r * MM };
  const contentW = W - m.l - m.r;
  const cols = Math.max(1, Math.min(3, Math.round(p.cols || 1)));
  const cgap = cols > 1 ? (p.cgap || 6) * MM : 0;
  const colW = (contentW - cgap * (cols - 1)) / cols;
  return { W, H, m, contentW, contentH: H - m.t - m.b, cols, cgap, colW };
}

/**
 * Columnes de diari: el motor reparteix els blocs en «franges» de l'alçada del full, com si cada
 * columna fos un full estret. La franja `s` va al full `s / cols` i a la columna `s % cols`.
 * A la vista Pàgina, l'editor és una sola columna estreta amb una franja rere l'altra, i cada bloc
 * es desplaça (posició relativa) fins a la seva columna: `slotShift` en dona el desplaçament.
 */
export function slotShift(box: { H: number; cols: number; colW: number; cgap: number }, s: number) {
  const c = box.cols || 1;
  return { dx: (s % c) * (box.colW + box.cgap), dy: (Math.floor(s / c) - s) * (box.H + GAP) };
}

/** Codis de capçalera i peu: `{pàgina}`, `{total}` i `{títol}` (també els antics `{n}`, `{N}` i `{title}`). */
export const TOKENS = { page: "{pàgina}", total: "{total}", title: "{títol}" };

export function fillTokens(s: string, n: number, N: number, title: string) {
  return s
    .replace(/\{(n|pàgina|pagina)\}/g, String(n))
    .replace(/\{(N|total)\}/g, String(N))
    .replace(/\{(title|títol|titol)\}/g, title || t("Sense títol"));
}
export function headerText(p: PageCfg, i: number, N: number, title: string) {
  return p.firstNoHeader && i === 0 ? "" : fillTokens(p.header, i + 1, N, title);
}
export function footerText(p: PageCfg, i: number, N: number, title: string) {
  return fillTokens(p.footer, i + 1, N, title);
}

export type MeasuredBlock = {
  /** Alçada exterior del bloc en px (no depèn de la posició: a la vista de pàgina no hi ha marges que es fusionin). */
  h: number;
  /** Títols: no es poden quedar sols al final d'una pàgina. */
  keepWithNext?: boolean;
  /** Salt de pàgina manual. */
  brk?: boolean;
  /**
   * Blocs que es poden partir: on acaba cada línia (paràgrafs) o cada element (llistes),
   * mesurat des de dalt del bloc. Si no hi és, el bloc no es parteix mai.
   */
  lines?: number[];
  /** Mínim de línies que han de quedar a cada costat d'un tall (2 per als paràgrafs, 1 per a les llistes). */
  minLines?: number;
  /** Mínim de línies del primer tros (taules: la capçalera i almenys una fila). */
  minFirst?: number;
  /** Alçada que s'afegeix a cada continuació (taules: la capçalera repetida). */
  repeatHead?: number;
  /** Imatges amb el text al voltant: no ocupen lloc al flux (`h` = 0), però necessiten aquest espai al full. */
  need?: number;
  /** Notes al peu que es criden dins del bloc: `line` és la línia (o l'element) on hi ha la crida. */
  notes?: { id: number; line: number; h: number }[];
};

/** Un tros d'un bloc partit: a partir de la línia `line` (comptant des de 0), el bloc continua al full `page`. */
export type Split = { index: number; line: number; page: number };

export type Layout = {
  /** Pàgina (0, 1, 2…) on comença cada bloc. */
  pageOf: number[];
  /** Espai vertical ocupat a cada pàgina. */
  used: number[];
  pages: number;
  /** Blocs que continuen al full següent. */
  splits: Split[];
  /** Full on va cada nota al peu (per `id`). */
  notePage: number[];
  /** Alçada de les notes de cada full (sense la ratlla de separació). */
  notesH: number[];
};

/**
 * Reparteix els blocs en pàgines.
 * - Un paràgraf o una llista que no hi cap es parteix per línies o elements, deixant com a mínim
 *   `minLines` a cada costat; si no es pot, passa sencer a la pàgina següent.
 * - Els títols que quedarien sols al final d'una pàgina hi passen amb el bloc que els segueix.
 * - Un salt manual comença un full nou; diversos salts seguits en fan només un,
 *   i un salt al final del document no crea cap pàgina buida.
 * - Les notes al peu van al full on hi ha la seva crida i en redueixen l'espai útil. Si la nota
 *   no hi cap, la línia que la crida passa al full següent amb ella. `noteSep` és la ratlla de sobre.
 * `firstOffset` és l'espai que ocupa el títol del document a la primera pàgina (o a les `firstSlots`
 * primeres franges, amb columnes).
 */
export function layoutBlocks(blocks: MeasuredBlock[], contentH: number, firstOffset = 0, noteSep = 0, firstSlots = 1): Layout {
  const pageOf: number[] = [];
  const used: number[] = [firstOffset];
  const notesH: number[] = [0];
  const notePage: number[] = [];
  const splits: Split[] = [];
  let page = 0;
  let firstOnPage = -1;
  let pendingBreak = false;
  const newPage = () => {
    page++;
    // Amb columnes, el títol del document ocupa la part de dalt de totes les columnes del primer full.
    used[page] = page < firstSlots ? firstOffset : 0;
    notesH[page] = 0;
    firstOnPage = -1;
  };
  /** Espai lliure del full, comptant les notes que ja hi té. */
  const avail = (p: number) => contentH - used[p] - (notesH[p] > 0 ? notesH[p] + noteSep : 0);
  /** Espai que ocupen unes notes noves en un full (amb la ratlla si encara no n'hi havia). */
  const need = (p: number, h: number) => (h > 0 ? h + (notesH[p] > 0 ? 0 : noteSep) : 0);
  const notesIn = (b: MeasuredBlock, from = 0, to = Infinity) => (b.notes ?? []).filter((n) => Math.max(0, n.line) >= from && Math.max(0, n.line) < to);
  const sum = (ns: { h: number }[]) => ns.reduce((a, n) => a + n.h, 0);
  const placeNotes = (b: MeasuredBlock, p: number, from = 0, to = Infinity) => {
    for (const n of notesIn(b, from, to)) {
      notesH[p] += n.h;
      notePage[n.id] = p;
    }
  };
  /** Quantes línies (des de `from`) caben en `room`, comptant les notes que criden. */
  const fit = (b: MeasuredBlock, from: number, room: number, p: number) => {
    const lines = b.lines!;
    const base = from > 0 ? lines[from - 1] : 0;
    let k = from;
    while (k < lines.length && lines[k] - base + need(p, sum(notesIn(b, from, k + 1))) <= room + 0.5) k++;
    return k - from;
  };

  /** Col·loca la resta d'un bloc partit (des de la línia `from`) a partir d'un full nou. */
  const placeRest = (i: number, b: MeasuredBlock, from: number) => {
    const lines = b.lines!;
    const min = b.minLines ?? 1;
    let start = from;
    for (;;) {
      newPage();
      splits.push({ index: i, line: start, page });
      firstOnPage = i;
      const base = lines[start - 1];
      const head = b.repeatHead ?? 0;
      const rest = b.h - base + head;
      if (rest + need(page, sum(notesIn(b, start))) <= contentH + 0.5) {
        used[page] = rest;
        placeNotes(b, page, start);
        return;
      }
      // Encara no hi cap: un altre tall dins del mateix bloc.
      let k = fit(b, start, contentH - head, page);
      if (lines.length - (start + k) < min) k = lines.length - start - min;
      if (k < 1) {
        used[page] = rest;
        placeNotes(b, page, start);
        return;
      }
      used[page] = lines[start + k - 1] - base + head;
      placeNotes(b, page, start, start + k);
      start += k;
    }
  };

  /** Prova de partir el bloc al full actual; torna true si ho ha fet. */
  const trySplit = (i: number, b: MeasuredBlock, min: number) => {
    if (!b.lines || b.lines.length < 2) return false;
    // Si hi cabrien gairebé totes, en reculem prou perquè al full següent en quedin `minLines`.
    const k = Math.min(fit(b, 0, avail(page), page), b.lines.length - (b.minLines ?? 1));
    if (k < min) return false;
    pageOf[i] = page;
    used[page] += b.lines[k - 1];
    placeNotes(b, page, 0, k);
    if (firstOnPage < 0) firstOnPage = i;
    placeRest(i, b, k);
    return true;
  };

  blocks.forEach((b, i) => {
    if (b.brk) {
      pageOf[i] = page;
      // Un salt al començament del document també compta: deixa la primera pàgina per a una portada dissenyada.
      if (used[page] > 0 || firstOnPage >= 0 || page === 0) pendingBreak = true;
      return;
    }
    if (pendingBreak) {
      newPage();
      pendingBreak = false;
    }
    // Una imatge flotant que no hi cap passa sencera al full següent (el text de sota la seguirà).
    if (b.need && b.need > avail(page) + 0.5 && (used[page] > 0 || firstOnPage >= 0)) newPage();
    if (b.h + need(page, sum(b.notes ?? [])) > avail(page) + 0.5) {
      // Primer, provem de partir-lo aquí mateix.
      if (trySplit(i, b, Math.max(used[page] > 0 ? (b.minLines ?? 1) : 1, b.minFirst ?? 1))) return;
      if (used[page] > 0) {
        // Arrossega els títols que tancaven la pàgina, si no eren l'únic contingut.
        let j = i;
        while (j - 1 > firstOnPage && firstOnPage >= 0 && blocks[j - 1].keepWithNext && !blocks[j - 1].brk && pageOf[j - 1] === page) j--;
        for (let k = j; k < i; k++) {
          used[page] -= blocks[k].h;
          notesH[page] -= sum(blocks[k].notes ?? []);
        }
        newPage();
        for (let k = j; k < i; k++) {
          pageOf[k] = page;
          used[page] += blocks[k].h;
          placeNotes(blocks[k], page);
          if (firstOnPage < 0) firstOnPage = k;
        }
        // En un full nou, un bloc més alt que el full també es parteix.
        if (b.h + need(page, sum(b.notes ?? [])) > avail(page) + 0.5 && trySplit(i, b, Math.max(1, b.minFirst ?? 1))) return;
      }
    }
    pageOf[i] = page;
    used[page] += b.h;
    placeNotes(b, page);
    if (firstOnPage < 0) firstOnPage = i;
  });
  return { pageOf, used, pages: page + 1, splits, notePage, notesH };
}

/**
 * Alçada de l'espai que cal posar abans de cada bloc que comença pàgina, perquè a la vista
 * contínua caigui just a la zona d'escriptura del full següent.
 */
export function spacersFor(layout: Layout, box: { H: number; m: { t: number; b: number }; contentH: number }, blocks: MeasuredBlock[]) {
  const out: { index: number; height: number; manual: boolean }[] = [];
  let prevPage = 0;
  blocks.forEach((b, i) => {
    if (b.brk) return;
    const p = layout.pageOf[i];
    if (p > prevPage) {
      const rest = Math.max(0, box.contentH - layout.used[prevPage]);
      const skipped = (p - prevPage - 1) * (box.H + GAP);
      // Hi ha un salt manual just abans (o abans dels títols arrossegats)?
      let k = i - 1;
      while (k >= 0 && !blocks[k].brk && layout.pageOf[k] === p) k--;
      out.push({ index: i, height: rest + box.m.b + GAP + box.m.t + skipped, manual: k >= 0 && !!blocks[k].brk });
      prevPage = p;
    }
    // Si el bloc s'ha partit, el següent continua al full on acaba.
    for (const sp of layout.splits) if (sp.index === i && sp.page > prevPage) prevPage = sp.page;
  });
  return out;
}
