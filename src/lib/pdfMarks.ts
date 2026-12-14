// Anotacions d'un PDF (com un editor de PDF): subratllats, línies a sota, ratllats, text escrit al full, dibuix a mà
// i firmes. Es desen al document de notes del costat (frontmatter) amb coordenades relatives a la pàgina (0–1, des
// de dalt a l'esquerra), i «Desa una còpia» les escriu de debò dins d'un PDF nou (l'original no es toca).
// pdf-lib (MIT) es carrega només en desar un PDF.
import type { PDFPage, PDFFont, RGB } from "pdf-lib";

export type Rect = [number, number, number, number];
export type HlStyle = "hl" | "under" | "strike";
export type Highlight = { id: string; page: number; rects: Rect[]; text: string; color: string; style?: HlStyle };
export type TextMark = { kind: "text"; id: string; page: number; x: number; y: number; w: number; text: string; size: number; color: string };
export type InkMark = { kind: "ink"; id: string; page: number; color: string; width: number; points: [number, number][] };
export type SignMark = { kind: "sign"; id: string; page: number; x: number; y: number; w: number; h: number; src: string };
export type Mark = TextMark | InkMark | SignMark;

export const HL_COLORS = ["#ffe58a", "#b9e6c3", "#bcd7f5", "#f6c2cf"];
export const INK_COLORS = ["#1f2a44", "#c43d3d", "#2f6fd6", "#1e7a4a", "#111111"];
/** Mida del text en fracció de l'amplada de la pàgina (12 pt en un A4 ≈ 0,0202). */
export const TEXT_SIZES = [0.0168, 0.0202, 0.0269, 0.0353];
export const LINE_H = 1.25;

const num = (v: unknown, lo = -0.5, hi = 1.5) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
const color = (v: unknown, list: string[]) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : list[0]);
export const newId = () => Math.random().toString(36).slice(2, 9);

/** Llegeix les anotacions del frontmatter, tolerant valors escrits a mà o fets malbé. */
export function readMarks(raw: unknown): Mark[] {
  if (!Array.isArray(raw)) return [];
  const out: Mark[] = [];
  for (const m of raw) {
    if (!m || typeof m !== "object") continue;
    const o = m as Record<string, unknown>;
    const page = Number(o.page);
    if (!Number.isInteger(page) || page < 1) continue;
    const id = String(o.id ?? newId());
    if (o.kind === "text") {
      const x = num(o.x), y = num(o.y), w = num(o.w, 0.01, 1.5), size = num(o.size, 0.004, 0.2);
      if (x == null || y == null || w == null || size == null || typeof o.text !== "string") continue;
      out.push({ kind: "text", id, page, x, y, w, text: o.text, size, color: color(o.color, INK_COLORS) });
    } else if (o.kind === "ink") {
      const pts = Array.isArray(o.points) ? o.points.filter((p): p is [number, number] => Array.isArray(p) && p.length === 2 && num(p[0]) != null && num(p[1]) != null) : [];
      const width = num(o.width, 0.0005, 0.05);
      if (pts.length < 2 || width == null) continue;
      out.push({ kind: "ink", id, page, color: color(o.color, INK_COLORS), width, points: pts });
    } else if (o.kind === "sign") {
      const x = num(o.x), y = num(o.y), w = num(o.w, 0.01, 1.5), h = num(o.h, 0.005, 1.5);
      if (x == null || y == null || w == null || h == null || typeof o.src !== "string" || !o.src) continue;
      out.push({ kind: "sign", id, page, x, y, w, h, src: o.src });
    }
  }
  return out;
}

/** Simplifica un traç (treu els punts gairebé alineats) perquè el fitxer no s'ompli de números. */
export function simplify(pts: [number, number][], tol = 0.0012): [number, number][] {
  if (pts.length < 3) return pts.map((p) => [round(p[0]), round(p[1])]);
  const keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let best = -1, bi = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const L = Math.hypot(bx - ax, by - ay);
    for (let i = a + 1; i < b; i++) {
      // Si els extrems coincideixen (un traç tancat, com un cercle), la distància és al punt.
      const d = L < 1e-9 ? Math.hypot(pts[i][0] - ax, pts[i][1] - ay) : Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L;
      if (d > best) (best = d), (bi = i);
    }
    if (best > tol) {
      keep[bi] = true;
      stack.push([a, bi], [bi, b]);
    }
  }
  return pts.filter((_, i) => keep[i]).map((p) => [round(p[0]), round(p[1])]);
}
const round = (n: number) => Math.round(n * 10000) / 10000;

let rgb: (r: number, g: number, b: number) => RGB;
const hex = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);

/** Passa un punt de la pàgina tal com es veu (0–1 des de dalt a l'esquerra) a coordenades del PDF, amb el gir de la pàgina. */
export function pdfPoint(page: { x: number; y: number; width: number; height: number; rotation: number }, u: number, v: number): [number, number] {
  const r = ((page.rotation % 360) + 360) % 360;
  const [a, b] = r === 90 ? [v, 1 - u] : r === 180 ? [1 - u, 1 - v] : r === 270 ? [1 - v, u] : [u, v];
  return [page.x + a * page.width, page.y + (1 - b) * page.height];
}

/** Treu els caràcters que la tipografia estàndard del PDF no pot escriure (en lloc de fallar). */
function encodable(font: PDFFont, s: string): string {
  let out = "";
  for (const ch of s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, "...")) {
    try {
      font.encodeText(ch);
      out += ch;
    } catch {
      out += "?";
    }
  }
  return out;
}

/** Talla el text en línies que caben a l'amplada donada (en punts). */
export function wrapLines(text: string, maxW: number, widthOf: (s: string) => number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/(\s+)/)) {
      const next = line + word;
      if (line.trim() && widthOf(next.trimEnd()) > maxW) {
        out.push(line.trimEnd());
        line = word.trimStart();
      } else line = next;
    }
    out.push(line.trimEnd());
  }
  return out;
}

/** Fa un PDF nou amb totes les anotacions escrites a dins. `images` dona les dades (data: URL) de cada firma. */
export async function buildAnnotatedPdf(original: Uint8Array, hls: Highlight[], marks: Mark[], images: Map<string, string>): Promise<Uint8Array> {
  const lib = await import("pdf-lib");
  const { PDFDocument, StandardFonts, degrees, LineCapStyle, BlendMode } = lib;
  rgb = lib.rgb;
  const pdf = await PDFDocument.load(original, { ignoreEncryption: true, updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const pages = pdf.getPages();
  const geo = (p: PDFPage) => {
    const cb = p.getCropBox();
    return { x: cb.x, y: cb.y, width: cb.width, height: cb.height, rotation: p.getRotation().angle };
  };
  /** Amplada i alçada de la pàgina tal com es veu (girada). */
  const shown = (g: ReturnType<typeof geo>) => (g.rotation % 180 ? { W: g.height, H: g.width } : { W: g.width, H: g.height });
  const embedded = new Map<string, Awaited<ReturnType<typeof pdf.embedPng>>>();

  for (const h of hls) {
    const p = pages[h.page - 1];
    if (!p) continue;
    const g = geo(p);
    const { W, H } = shown(g);
    const c = hex(color(h.color, HL_COLORS));
    for (const [x, y, w, hh] of h.rects) {
      if (!h.style || h.style === "hl") {
        const [x0, y0] = pdfPoint(g, x, y + hh);
        p.drawRectangle({ x: x0, y: y0, width: w * W, height: hh * H, color: c, opacity: 0.55, blendMode: BlendMode.Multiply, rotate: degrees(g.rotation) });
      } else {
        const v = h.style === "under" ? y + hh * 0.96 : y + hh * 0.55;
        const th = Math.max(0.7, hh * H * 0.07);
        p.drawLine({ start: { x: pdfPoint(g, x, v)[0], y: pdfPoint(g, x, v)[1] }, end: { x: pdfPoint(g, x + w, v)[0], y: pdfPoint(g, x + w, v)[1] }, thickness: th, color: c });
      }
    }
  }

  for (const m of marks) {
    const p = pages[m.page - 1];
    if (!p) continue;
    const g = geo(p);
    const { W } = shown(g);
    if (m.kind === "ink") {
      const th = m.width * W;
      for (let i = 1; i < m.points.length; i++) {
        const [ax, ay] = pdfPoint(g, ...m.points[i - 1]);
        const [bx, by] = pdfPoint(g, ...m.points[i]);
        p.drawLine({ start: { x: ax, y: ay }, end: { x: bx, y: by }, thickness: th, color: hex(m.color), lineCap: LineCapStyle.Round });
      }
    } else if (m.kind === "text") {
      const size = m.size * W;
      const lines = wrapLines(encodable(font, m.text), m.w * W, (s) => font.widthOfTextAtSize(s, size));
      lines.forEach((line, i) => {
        if (!line) return;
        // La línia base, a ~80 % de l'alçada de cada línia.
        const [x, y] = pdfPoint(g, m.x, m.y + (size * (i * LINE_H + 0.92)) / shown(g).H);
        p.drawText(line, { x, y, size, font, color: hex(m.color), rotate: degrees(g.rotation) });
      });
    } else if (m.kind === "sign") {
      const data = images.get(m.src);
      if (!data) continue;
      let img = embedded.get(m.src);
      if (!img) {
        const b64 = data.split(",")[1] ?? "";
        img = /^data:image\/jpe?g/i.test(data) ? await pdf.embedJpg(b64) : await pdf.embedPng(b64);
        embedded.set(m.src, img);
      }
      const [x, y] = pdfPoint(g, m.x, m.y + m.h);
      p.drawImage(img, { x, y, width: m.w * W, height: m.h * shown(g).H, rotate: degrees(g.rotation) });
    }
  }
  return pdf.save();
}
