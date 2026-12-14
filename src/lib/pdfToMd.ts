// Converteix un PDF en un document editable (Markdown). Llegeix el text amb pdf.js en l'ordre en què és al PDF
// (així les dues columnes d'un article surten una darrere de l'altra) i en refà l'estructura: títols per la mida
// de la lletra, paràgrafs pels espais entre línies, llistes, negretes i cursives, paraules partides a final de
// línia, i treu les capçaleres, els peus i els números de pàgina que es repeteixen. Les imatges no es converteixen.
import type { PDFDocumentProxy } from "pdfjs-dist";

/** Un tros de text amb el mateix estil. */
export type Run = { s: string; bold?: boolean; italic?: boolean };
/** Una línia del PDF: posició (punts, des de dalt), mida de la lletra i trossos. */
export type Line = { page: number; x: number; y: number; w: number; size: number; runs: Run[]; pageH: number };

const text = (l: Line) => l.runs.map((r) => r.s).join("");
const BULLET = /^\s*([•·▪◦‣●○■□–—*-])\s+/;
// Les lletres, només amb parèntesi («a)»): «J. & Smith» és una inicial, no una llista.
const NUMBERED = /^\s*(\d{1,3}[.)]|[a-z]\))\s+/;

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/** Escapa el que Markdown llegiria com a format. */
function esc(s: string): string {
  return s.replace(/([\\`*_[\]<])/g, "\\$1").replace(/\$/g, "\\$");
}
function escStart(s: string): string {
  return s.replace(/^(\s*)(#{1,6}\s|>|[+-]\s|\d+[.)]\s)/, (_m, sp, g) => sp + "\\" + g);
}

/** Els trossos amb format, ajuntant els veïns del mateix estil («**una** **frase**» → «**una frase**»). */
function inline(runs: Run[]): string {
  const merged: Run[] = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && !!last.bold === !!r.bold && !!last.italic === !!r.italic) last.s += r.s;
    else merged.push({ ...r });
  }
  return merged
    .map((r) => {
      const e = esc(r.s);
      // Un signe de puntuació sol en negreta («15**,**») no es marca.
      if (!/[\p{L}\p{N}]/u.test(e) || (!r.bold && !r.italic)) return e;
      const m = /^(\s*)(.*?)(\s*)$/s.exec(e)!;
      const mark = r.bold && r.italic ? "***" : r.bold ? "**" : "*";
      return `${m[1]}${mark}${m[2]}${mark}${m[3]}`;
    })
    .join("");
}

/** Línies que es repeteixen a dalt o a baix de moltes pàgines (capçaleres, peus, números de pàgina). */
function furniture(lines: Line[], pages: number): Set<Line> {
  const out = new Set<Line>();
  const key = (l: Line) => text(l).trim().toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ");
  const edge = (l: Line) => l.y < l.pageH * 0.09 || l.y > l.pageH * 0.91;
  const count = new Map<string, Set<number>>();
  for (const l of lines) {
    if (!edge(l)) continue;
    const k = key(l);
    if (!count.has(k)) count.set(k, new Set());
    count.get(k)!.add(l.page);
  }
  for (const l of lines) {
    if (!edge(l)) continue;
    const t = text(l).trim();
    const pagesWith = count.get(key(l))?.size ?? 0;
    if (/^(\d{1,4}|[ivxlc]{1,6}|(p\.|pàg\.|page|página|pàgina)\s*\d+(\s*(of|de)\s*\d+)?|\d+\s*(\/|of|de)\s*\d+)$/i.test(t)) out.add(l);
    else if (pages >= 3 && pagesWith >= Math.max(3, pages * 0.4)) out.add(l);
  }
  return out;
}

/** El Markdown a partir de les línies de totes les pàgines. */
export function linesToMarkdown(all: Line[], pages: number): string {
  const skip = furniture(all, pages);
  // Números de línia al marge (manuscrits): números sols a l'esquerra del text, molts a la mateixa pàgina.
  const byPage = new Map<number, Line[]>();
  for (const l of all) (byPage.get(l.page) ?? byPage.set(l.page, []).get(l.page)!).push(l);
  for (const ls of byPage.values()) {
    const isNum = (l: Line) => /^\s*\d{1,4}(\s+\d{1,4})*\s*$/.test(text(l));
    const left = median(ls.filter((l) => !isNum(l)).map((l) => l.x));
    const nums = ls.filter((l) => isNum(l) && (l.x < left - 6 || l.x > left + 380));
    if (nums.length >= 5) for (const l of nums) skip.add(l);
  }
  const lines = all.filter((l) => !skip.has(l) && text(l).trim());
  if (!lines.length) return "";
  // La mida del text normal: la que té més caràcters.
  const bySize = new Map<number, number>();
  for (const l of lines) bySize.set(Math.round(l.size * 2) / 2, (bySize.get(Math.round(l.size * 2) / 2) ?? 0) + text(l).length);
  const body = [...bySize.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const headSizes = [...new Set(lines.filter((l) => l.size >= body * 1.15 && text(l).length < 160).map((l) => Math.round(l.size * 2) / 2))].sort((a, b) => b - a).slice(0, 3);
  const levelOf = (l: Line) => {
    const i = headSizes.indexOf(Math.round(l.size * 2) / 2);
    return i < 0 ? 0 : i + 1;
  };
  const bodyLines = lines.filter((l) => Math.abs(l.size - body) < 0.6);
  const gap = median(bodyLines.slice(1).map((l, i) => l.y - bodyLines[i].y).filter((d) => d > 0 && d < body * 3)) || body * 1.2;
  const colW = median(bodyLines.map((l) => l.w)) || 400;

  type Block = { kind: "h"; level: number; text: string } | { kind: "p" | "li" | "ol"; runs: Run[] };
  const blocks: Block[] = [];
  let prev: Line | null = null;
  const endsSentence = (s: string) => /[.:!?;»")\]]\s*$/.test(s);
  for (const l of lines) {
    const raw = text(l);
    const level = levelOf(l);
    const allBold = l.runs.every((r) => !r.s.trim() || r.bold);
    // Un títol: lletra més grossa, o una línia curta tota en negreta i separada.
    const afterHead = blocks[blocks.length - 1]?.kind === "h";
    // «3.1 Resultats descriptius»: una línia curta amb número d'apartat, després d'un final de frase.
    const sectionLine = /^\s*\d+(\.\d+)+\.?\s+\p{Lu}/u.test(raw) && raw.trim().length < 90 && !endsSentence(raw) && l.w < colW * 0.75 && (!prev || afterHead || endsSentence(text(prev)));
    const isHead = level > 0 || sectionLine || (allBold && raw.trim().length < 90 && !endsSentence(raw) && /\p{L}/u.test(raw) && (!prev || afterHead || l.page !== prev.page || l.y - prev.y > gap * 1.3));
    if (isHead) {
      // «3.1 Resultats» és un nivell per sota de «3. Resultats».
      const num = /^\s*(\d+(?:\.\d+)*)\.?\s/.exec(raw);
      const depth = num ? num[1].split(".").length : 1;
      const lv = level || Math.min(headSizes.length + depth, 3);
      const last = blocks[blocks.length - 1];
      // Un títol de dues línies (si la segona no comença amb un número d'apartat).
      if (last?.kind === "h" && !num && prev && l.page === prev.page && Math.abs(l.size - prev.size) < 0.6 && l.y - prev.y < l.size * 1.8) last.text += " " + raw.trim();
      else blocks.push({ kind: "h", level: lv, text: raw.trim() });
      prev = l;
      continue;
    }
    const bullet = BULLET.exec(raw);
    const numbered = bullet ? null : NUMBERED.exec(raw);
    const last = blocks[blocks.length - 1];
    const sameFlow =
      prev &&
      last &&
      last.kind !== "h" &&
      Math.abs(l.size - prev.size) < 0.8 &&
      (l.page === prev.page ? l.y - prev.y > 0 && l.y - prev.y < gap * 1.45 : !endsSentence(text(prev))) &&
      // L'última línia d'un paràgraf sol ser curta i acabar amb punt.
      !(endsSentence(text(prev)) && prev.w < colW * 0.8 && l.page === prev.page);
    if (bullet || numbered) {
      const cut = (bullet ?? numbered)![0].length;
      const runs = trimRuns(l.runs, cut);
      blocks.push({ kind: bullet ? "li" : "ol", runs });
    } else if (sameFlow) {
      const b = last as { runs: Run[] };
      const tail = b.runs[b.runs.length - 1];
      // Paraula partida a final de línia: «comu-» + «nitat» → «comunitat».
      if (tail && /[a-zà-ÿ]-$/i.test(tail.s) && /^[a-zà-ÿ]/.test(raw)) tail.s = tail.s.slice(0, -1);
      else if (tail && !/\s$/.test(tail.s)) tail.s += " ";
      b.runs.push(...l.runs.map((r) => ({ ...r })));
    } else blocks.push({ kind: "p", runs: l.runs.map((r) => ({ ...r })) });
    prev = l;
  }

  const out: string[] = [];
  blocks.forEach((b, i) => {
    if (b.kind === "h") out.push(`${"#".repeat(b.level)} ${esc(b.text.replace(/\s+/g, " "))}`);
    else {
      const s = inline(b.runs).replace(/\s+/g, " ").trim();
      if (!s) return;
      if (b.kind === "li") out.push(`- ${s}`);
      else if (b.kind === "ol") out.push(`1. ${s}`);
      else out.push(escStart(s));
    }
    // Els elements d'una llista van junts.
    const next = blocks[i + 1];
    if (next && (b.kind === "li" || b.kind === "ol") && next.kind === b.kind) out.push("\n");
    else out.push("\n\n");
  });
  return out.join("").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

function trimRuns(runs: Run[], n: number): Run[] {
  const out: Run[] = [];
  for (const r of runs) {
    if (n <= 0) out.push({ ...r });
    else if (r.s.length <= n) n -= r.s.length;
    else {
      out.push({ ...r, s: r.s.slice(n) });
      n = 0;
    }
  }
  return out;
}

/** Llegeix les línies de text d'un PDF obert amb pdf.js. */
export async function pdfLines(doc: PDFDocumentProxy, onPage?: (n: number) => void): Promise<Line[]> {
  const out: Line[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    onPage?.(n);
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    // El nom real de cada tipografia (per saber si és negreta o cursiva): cal carregar la pàgina.
    const names = new Map<string, string>();
    try {
      await page.getOperatorList();
      for (const it of tc.items) {
        if (!("fontName" in it) || names.has(it.fontName)) continue;
        try {
          const f = page.commonObjs.get(it.fontName) as { name?: string; bold?: boolean; black?: boolean; italic?: boolean } | undefined;
          names.set(it.fontName, `${f?.name ?? ""}${f?.bold || f?.black ? " bold" : ""}${f?.italic ? " italic" : ""}`);
        } catch {
          names.set(it.fontName, "");
        }
      }
    } catch {
      /* sense noms: sense negretes */
    }
    let cur: Line | null = null;
    for (const it of tc.items) {
      if (!("str" in it)) continue;
      const [a, b, , d, e, f] = it.transform as number[];
      const size = Math.hypot(b, d) || Math.abs(a) || 10;
      const [x, y] = vp.convertToViewportPoint(e, f);
      const fam = (names.get(it.fontName) ?? "") + " " + (tc.styles[it.fontName]?.fontFamily ?? "");
      const run: Run = { s: it.str, bold: /bold|black|heavy|semibold|demi/i.test(fam) || undefined, italic: /italic|oblique|slanted/i.test(fam) || undefined };
      const w = it.width;
      if (cur && Math.abs(y - cur.y) < Math.max(size, cur.size) * 0.45 && x >= cur.x + cur.w - size * 0.5) {
        const gapX = x - (cur.x + cur.w);
        const lastS = cur.runs[cur.runs.length - 1].s;
        if (gapX > size * 0.18 && !/\s$/.test(lastS) && !/^\s/.test(it.str)) cur.runs.push({ s: " " });
        if (it.str) cur.runs.push(run);
        cur.w = Math.max(cur.w, x + w - cur.x);
        cur.size = Math.max(cur.size, it.str.trim() ? size : 0);
      } else {
        if (cur && text(cur).trim()) out.push(cur);
        cur = it.str.trim() ? { page: n, x, y, w, size, runs: [run], pageH: vp.height } : null;
      }
      if (it.hasEOL && cur) {
        if (text(cur).trim()) out.push(cur);
        cur = null;
      }
    }
    if (cur && text(cur).trim()) out.push(cur);
    page.cleanup();
  }
  return out;
}
