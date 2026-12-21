// Exportació a Word (.docx). Es fa a partir del document de l'editor (no del Markdown), amb els
// estils de pàgina del document: mida i marges, tipografies, interlineat, capçalera i peu amb el
// número de pàgina, títols (numerats si cal), llistes, cites, codi, taules, imatges, signatures,
// notes al peu (de debò, de Word), l'índex (un camp de Word amb els nostres números de pàgina, que
// Word actualitza en obrir-lo) i la bibliografia.
import { asKind, capRef, capWord, captionEntries, captionNumbers } from "../editor/caption";
import { diagramPng, svgPng } from "./diagram";
import { isChartLang, renderChart } from "./chart";
import { isDiagramLang } from "../editor/diagramBlock";
import { equationNumbers, mathml } from "../editor/math";
import { mathmlToOmml } from "./omml";
import { wordFontName } from "./fonts";
import { isShape, SHAPE_SIZE, shapePaint, shapePng, type ShapeKind } from "./shapes";
import type { FreeBoxAttrs } from "../editor/freebox";
import {
  AlignmentType,
  Bookmark,
  CommentRangeEnd,
  CommentRangeStart,
  CommentReference,
  BorderStyle,
  Document,
  ExternalHyperlink,
  FootnoteReferenceRun,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  ImportedXmlComponent,
  HorizontalPositionAlign,
  HorizontalPositionRelativeFrom,
  TextWrappingSide,
  TextWrappingType,
  VerticalPositionRelativeFrom,
  LevelFormat,
  Packer,
  PageBreak,
  PageNumber,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableOfContents,
  TableRow,
  TextRun,
  TabStopType,
  InsertedTextRun,
  DeletedTextRun,
  WidthType,
  type IParagraphOptions,
  type ParagraphChild,
} from "docx";
import type { Node as PMNode, Mark } from "@tiptap/pm/model";
import { bibRefs, citeStyleNow, citeTexts, entryOf } from "../editor/citation";
import { isNumeric } from "./cite";
import { tocEntries } from "../editor/toc";
import { locale, t } from "../i18n";
import { pageBox, type PageCfg } from "./page";

export type DocxInput = {
  doc: PMNode;
  cfg: PageCfg;
  title: string;
  headers: boolean;
  /** Full (0, 1…) on comença cada bloc de primer nivell, segons la vista Pàgina (per a l'índex). */
  pageOf: number[] | null;
  /** Imatge com a URL de dades a partir del `src` del document. */
  resolve: (src: string) => Promise<string>;
};

const TW_PER_MM = 1440 / 25.4;
const hex = (c: string) => c.replace("#", "").toUpperCase();
/** Primera família de la llista CSS (la que s'escriu al .docx). */
/** Nom de la tipografia a Word: els equivalents mètrics (Tinos…) hi van amb el nom original (Times New Roman…). */
const FONT_NAME = new Proxy({} as Record<string, string>, { get: (_t, k: string) => wordFontName(k) });
const MONO = "Consolas";
const ALIGN = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED } as const;
const alignOf = (a: unknown) => (a === "center" || a === "right" || a === "justify" || a === "left" ? ALIGN[a] : undefined);

type Img = { data: Uint8Array; type: "png" | "jpg" | "gif"; w: number; h: number };

function b64ToBytes(b64: string) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Llegeix una imatge (URL de dades) i, si Word no l'accepta tal qual (webp, svg, avif…), la passa a PNG. */
async function loadImage(url: string): Promise<Img | null> {
  const el = new window.Image();
  el.decoding = "async";
  el.src = url;
  try {
    await el.decode();
  } catch {
    return null;
  }
  const w = el.naturalWidth || 300;
  const h = el.naturalHeight || 150;
  const m = /^data:image\/(png|jpe?g|gif);base64,(.*)$/i.exec(url);
  if (m) return { data: b64ToBytes(m[2]), type: m[1].toLowerCase() === "png" ? "png" : m[1].toLowerCase() === "gif" ? "gif" : "jpg", w, h };
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  c.getContext("2d")!.drawImage(el, 0, 0);
  const png = c.toDataURL("image/png").split(",")[1];
  return { data: b64ToBytes(png), type: "png", w, h };
}

export async function buildDocx(input: DocxInput): Promise<string> {
  const { doc, cfg, title } = input;
  const box = pageBox(cfg);
  const font = FONT_NAME[cfg.font] ?? cfg.font;
  const hfont = FONT_NAME[cfg.hfont] ?? cfg.hfont;
  const size = Math.round(cfg.pt * 2); // mitjos punts
  const after = Math.round(cfg.pt * 0.7 * 20);
  const line = Math.round(cfg.lh * 240);
  const pxToEmuPx = (px: number) => Math.round(px); // docx fa servir píxels a 96 ppp

  // Imatges: es carreguen totes abans de construir el document.
  const imgs = new Map<string, Img | null>();
  const srcs: string[] = [];
  doc.descendants((n) => {
    if ((n.type.name === "image" || n.type.name === "signature" || n.type.name === "freeBox") && n.attrs.src) srcs.push(String(n.attrs.src));
  });
  await Promise.all(
    [...new Set(srcs)].map(async (s) => {
      try {
        imgs.set(s, await loadImage(await input.resolve(s)));
      } catch {
        imgs.set(s, null);
      }
    }),
  );

  // Diagrames (Mermaid): es dibuixen abans com a imatges.
  const diagrams = new Map<string, Img | null>();
  const dcodes: string[] = [];
  doc.descendants((n) => {
    if (n.type.name === "codeBlock" && isDiagramLang(n.attrs.language)) dcodes.push(n.textContent);
  });
  await Promise.all([...new Set(dcodes)].map(async (c) => diagrams.set(c, await diagramPng(c, box.contentW).catch(() => null))));
  // Gràfics de dades: el mateix SVG que es veu, passat a imatge.
  const ccodes: string[] = [];
  doc.descendants((n) => {
    if (n.type.name === "codeBlock" && isChartLang(n.attrs.language)) ccodes.push(n.textContent);
  });
  await Promise.all(
    [...new Set(ccodes)].map(async (c) => {
      const r = renderChart(c);
      diagrams.set(c, "svg" in r ? await svgPng(r.svg, box.contentW).catch(() => null) : null);
    }),
  );

  // Equacions: de LaTeX a equacions de Word (OMML), editables a Word.
  const omml = new Map<string, string | null>();
  const eqJobs: Promise<void>[] = [];
  doc.descendants((n) => {
    if (n.type.name !== "mathInline" && n.type.name !== "mathBlock") return;
    const key = `${n.type.name === "mathBlock" ? "D" : "I"}${n.attrs.latex}`;
    if (omml.has(key)) return;
    omml.set(key, null);
    eqJobs.push(
      mathml(String(n.attrs.latex), n.type.name === "mathBlock")
        .then((ml) => void omml.set(key, mathmlToOmml(ml, false)))
        .catch(() => undefined),
    );
  });
  await Promise.all(eqJobs);
  const eqNums = equationNumbers(doc);
  const ommlRun = (n: PMNode): ParagraphChild | null => {
    const x = omml.get(`${n.type.name === "mathBlock" ? "D" : "I"}${n.attrs.latex}`);
    return x ? (ImportedXmlComponent.fromXmlString(x) as unknown as ParagraphChild) : null;
  };

  const footnotes: Record<number, { children: Paragraph[] }> = {};
  const capNums = captionNumbers(doc);
  const capAll = captionEntries(doc);
  const capSeq = { fig: 0, tbl: 0 };
  let revId = 1000;
  const revDate = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  // Comentaris: es converteixen en comentaris de Word (un per identificador).
  const comments: { id: number; author: string; date: Date; children: Paragraph[] }[] = [];
  const commentNum = new Map<string, number>();
  let fnId = 0;
  const cites = citeTexts(doc);
  let citeK = 0;

  /* ---------- Text en línia ---------- */
  type RunStyle = { bold?: boolean; italics?: boolean; strike?: boolean; mono?: boolean; color?: string; shade?: string; size?: number; font?: string };
  const styleOf = (marks: readonly Mark[], base: RunStyle): RunStyle => {
    const s: RunStyle = { ...base };
    for (const m of marks) {
      if (m.type.name === "bold") s.bold = true;
      else if (m.type.name === "italic") s.italics = true;
      else if (m.type.name === "strike") s.strike = true;
      else if (m.type.name === "code") s.mono = true;
      else if (m.type.name === "textColor" && m.attrs.color) s.color = hex(String(m.attrs.color));
      else if (m.type.name === "highlight" && m.attrs.color) s.shade = hex(String(m.attrs.color));
      else if (m.type.name === "fontSize" && Number(m.attrs.size)) s.size = Math.round((base.size ?? size) * Number(m.attrs.size));
    }
    return s;
  };
  const run = (text: string, s: RunStyle, extra: Record<string, unknown> = {}) =>
    new TextRun({
      text,
      bold: s.bold,
      italics: s.italics,
      strike: s.strike,
      color: s.color,
      size: s.size ?? (s.mono ? Math.round(size * 0.85) : undefined),
      font: s.mono ? MONO : s.font,
      shading: s.shade ? { type: ShadingType.CLEAR, color: "auto", fill: s.shade } : s.mono ? { type: ShadingType.CLEAR, color: "auto", fill: "F5F0E7" } : undefined,
      ...extra,
    });

  function inline(n: PMNode, base: RunStyle = {}): ParagraphChild[] {
    const out: ParagraphChild[] = [];
    let openCm: number | null = null;
    const closeCm = () => {
      if (openCm == null) return;
      out.push(new CommentRangeEnd(openCm), new TextRun({ children: [new CommentReference(openCm)] }));
      openCm = null;
    };
    n.forEach((c) => {
      const cm = c.marks.find((m) => m.type.name === "comment");
      const cid = cm ? String(cm.attrs.id) : null;
      const num = cid != null ? commentNum.get(cid) ?? (() => {
        const k = comments.length;
        commentNum.set(cid, k);
        comments.push({ id: k, author: "Quire Notes", date: new Date(), children: [new Paragraph(String(cm!.attrs.text ?? ""))] });
        return k;
      })() : null;
      if (num !== openCm) {
        closeCm();
        if (num != null) {
          out.push(new CommentRangeStart(num));
          openCm = num;
        }
      }
      const s = styleOf(c.marks, base);
      const link = c.marks.find((m) => m.type.name === "link");
      let piece: ParagraphChild | null = null;
      const rev = c.isText ? c.marks.find((m) => m.type.name === "insertion" || m.type.name === "deletion") : undefined;
      if (rev) {
        // Canvis suggerits: a Word, canvis del control de canvis.
        const o = { id: ++revId, author: String(rev.attrs.author || "Quire Notes"), date: revDate, text: c.text ?? "", bold: s.bold, italics: s.italics, color: s.color, size: s.size, font: s.mono ? MONO : s.font };
        piece = rev.type.name === "insertion" ? new InsertedTextRun(o) : new DeletedTextRun(o);
      } else if (c.isText) piece = run(c.text ?? "", s);
      else if (c.type.name === "hardBreak") piece = new TextRun({ text: "", break: 1 });
      else if (c.type.name === "footnote") {
        const id = ++fnId;
        footnotes[id] = { children: [new Paragraph({ children: [new TextRun({ text: String(c.attrs.text ?? "") })] })] };
        piece = new FootnoteReferenceRun(id);
      } else if (c.type.name === "citation") piece = run(cites[citeK++] ?? "", s);
      else if (c.type.name === "mathInline") piece = ommlRun(c) ?? run(String(c.attrs.latex ?? ""), { ...s, italics: true });
      else if (c.type.name === "xref") {
        const e = capNums.get(`${c.attrs.kind}:${c.attrs.label}`);
        piece = run(capRef(asKind(c.attrs.kind), e?.num ?? null), s);
      } else if (c.type.name === "wikiLink") piece = run(String(c.attrs.label || c.attrs.target || c.textContent || ""), s);
      else if (c.textContent) piece = run(c.textContent, s);
      if (!piece) return;
      if (link && c.isText && link.attrs.href) out.push(new ExternalHyperlink({ link: String(link.attrs.href), children: [run(c.text ?? "", { ...s, color: hex(cfg.hcolor) }, { underline: {} })] }));
      else out.push(piece);
    });
    closeCm();
    return out;
  }

  /* ---------- Blocs ---------- */
  let children: (Paragraph | Table | TableOfContents)[] = [];
  let listInstance = 0;
  // Numeració dels títols, la mateixa que «Numera els títols» (els H1 no es numeren).
  let h2 = 0;
  let h3 = 0;

  const imageParagraph = (src: string, widthPct: number | null, align: unknown, maxH = box.contentH, wrap = false) => {
    const im = imgs.get(src);
    if (!im) return new Paragraph({ children: [new TextRun({ text: t("[Imatge que no s'ha trobat]"), italics: true, color: "8A3B2B" })] });
    let w = widthPct ? (box.colW * widthPct) / 100 : Math.min(im.w, box.colW);
    let h = (w * im.h) / im.w;
    if (h > maxH) {
      w = (w * maxH) / h;
      h = maxH;
    }
    if (wrap) {
      // Text al voltant: imatge flotant ancorada al paràgraf (Word hi fa passar el text pel costat).
      const gap = Math.round(4 * (96 / 25.4) * 9525);
      return new Paragraph({
        spacing: { after: 0, line: 240 },
        keepNext: true,
        children: [
          new ImageRun({
            type: im.type,
            data: im.data,
            transformation: { width: pxToEmuPx(w), height: pxToEmuPx(h) },
            floating: {
              horizontalPosition: { relative: HorizontalPositionRelativeFrom.COLUMN, align: align === "right" ? HorizontalPositionAlign.RIGHT : HorizontalPositionAlign.LEFT },
              verticalPosition: { relative: VerticalPositionRelativeFrom.PARAGRAPH, offset: 0 },
              wrap: { type: TextWrappingType.SQUARE, side: TextWrappingSide.BOTH_SIDES },
              margins: { left: align === "right" ? gap : 0, right: align === "right" ? 0 : gap, bottom: gap },
            },
          }),
        ],
      });
    }
    return new Paragraph({
      alignment: alignOf(align) ?? AlignmentType.CENTER,
      keepNext: true,
      children: [new ImageRun({ type: im.type, data: im.data, transformation: { width: pxToEmuPx(w), height: pxToEmuPx(h) } })],
    });
  };

  /** Imatges lliures: flotants respecte del full, al mateix lloc. Van ancorades al primer bloc del seu full. */
  const freeImgs: { page: number; x: number; y: number; w: number; src: string; back: boolean; rot: number; z: number }[] = [];
  const shapeJobs: Promise<void>[] = [];
  doc.forEach((n) => {
    if (n.type.name === "freeBox" && n.attrs.src) freeImgs.push({ page: Number(n.attrs.page) || 1, x: +n.attrs.x, y: +n.attrs.y, w: +n.attrs.w, src: String(n.attrs.src), back: !!n.attrs.back, rot: +n.attrs.rot || 0, z: +n.attrs.z || 0 });
    else if (n.type.name === "freeBox" && isShape(n.attrs.shape)) {
      // Word no llegeix les nostres formes: van com una imatge flotant (amb el text a dins) al mateix lloc.
      const a = n.attrs as FreeBoxAttrs & { shape: ShapeKind };
      const h = a.h || SHAPE_SIZE[a.shape].h;
      const pad = shapePaint(a).sw;
      const key = `shape:${a.id}`;
      freeImgs.push({ page: Number(a.page) || 1, x: +a.x - pad, y: +a.y - pad, w: +a.w + pad * 2, src: key, back: !!a.back, rot: +(a.rot ?? 0) || 0, z: +(a.z ?? 0) || 0 });
      shapeJobs.push(
        shapePng({ ...a, h, font: FONT_NAME[cfg.hfont] ?? cfg.hfont }).then((im) => {
          imgs.set(key, im);
        }),
      );
    }
  });
  await Promise.all(shapeJobs);
  const anchored = new Set<number>();
  const freeAnchor = (page: number) => {
    if (anchored.has(page)) return;
    anchored.add(page);
    // En ordre de capa: a Word, la que s'ancora després queda per sobre. (La transparència no passa a Word.)
    const mine = freeImgs.filter((f) => f.page === page && imgs.get(f.src)).sort((p, q) => p.z - q.z);
    if (!mine.length) return;
    const mm = 96 / 25.4;
    children.push(
      new Paragraph({
        spacing: { after: 0, line: 240 },
        children: mine.map((f) => {
          const im = imgs.get(f.src)!;
          const w = f.w * mm;
          return new ImageRun({
            type: im.type,
            data: im.data,
            transformation: { width: pxToEmuPx(w), height: pxToEmuPx((w * im.h) / im.w), ...(f.rot ? { rotation: f.rot } : {}) },
            floating: {
              behindDocument: f.back,
              horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: Math.round(f.x * mm * 9525) },
              verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: Math.round(f.y * mm * 9525) },
              wrap: { type: TextWrappingType.NONE },
              allowOverlap: true,
            },
          });
        }),
      }),
    );
  };

  function list(n: PMNode, ordered: boolean, level: number, inst: number, base: RunStyle = {}) {
    n.forEach((li) => {
      let first = true;
      li.forEach((c) => {
        if (c.type.name === "bulletList" || c.type.name === "orderedList") {
          const nested = c.type.name === "orderedList";
          list(c, nested, level + 1, nested ? ++listInstance : inst, base);
          return;
        }
        const opts: IParagraphOptions = first
          ? { numbering: { reference: ordered ? "num" : "bul", level: Math.min(level, 8), instance: ordered ? inst : 0 }, children: inline(c, base), spacing: { after: Math.round(after / 4) } }
          : { indent: { left: 720 * (level + 1) }, children: inline(c, base), spacing: { after: Math.round(after / 4) } };
        children.push(new Paragraph(opts));
        first = false;
      });
    });
  }

  /** Llista de tasques: una casella (☐ o ☑) davant de cada element, sagnat segons el nivell. */
  function tasks(n: PMNode, level: number) {
    n.forEach((li) => {
      let first = true;
      li.forEach((c) => {
        if (c.type.name === "taskList") return tasks(c, level + 1);
        if (c.type.name === "bulletList" || c.type.name === "orderedList") return list(c, c.type.name === "orderedList", level + 1, ++listInstance);
        const box = first ? [new TextRun({ text: li.attrs.checked ? "☑ " : "☐ " })] : [];
        children.push(new Paragraph({ indent: { left: 360 * (level + 1), hanging: first ? 280 : 0 }, children: [...box, ...inline(c)], spacing: { after: Math.round(after / 4) } }));
        first = false;
      });
    });
  }

  /** Converteix un bloc. `index` és la posició entre els blocs de primer nivell (-1 dins de columnes). */
  const block = (n: PMNode, index: number): void => {
    const ty = n.type.name;
    if (ty === "paragraph") {
      children.push(new Paragraph({ alignment: alignOf(n.attrs.textAlign), children: inline(n) }));
    } else if (ty === "heading") {
      const level = Number(n.attrs.level) || 1;
      if (level === 2) {
        h2++;
        h3 = 0;
      } else if (level === 3) h3++;
      const num = cfg.hnum ? (level === 2 ? `${h2}. ` : level === 3 ? `${h2}.${h3} ` : "") : "";
      const kids = inline(n);
      const content: ParagraphChild[] = num ? [new TextRun({ text: num }), ...kids] : kids;
      children.push(
        new Paragraph({
          heading: level === 1 ? HeadingLevel.HEADING_1 : level === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3,
          alignment: alignOf(n.attrs.textAlign),
          children: index >= 0 ? [new Bookmark({ id: `sec-${index}`, children: content })] : content,
        }),
      );
    } else if (ty === "taskList") {
      tasks(n, 0);
    } else if (ty === "bulletList" || ty === "orderedList") {
      list(n, ty === "orderedList", 0, ty === "orderedList" ? ++listInstance : 0);
    } else if (ty === "blockquote") {
      n.forEach((c) => {
        if (c.type.name === "bulletList" || c.type.name === "orderedList") list(c, c.type.name === "orderedList", 1, ++listInstance, { italics: true, color: "5E554A" });
        else
          children.push(
            new Paragraph({
              indent: { left: 400 },
              border: { left: { style: BorderStyle.SINGLE, size: 18, color: "D2C6B3", space: 10 } },
              children: inline(c, { italics: true, color: "5E554A" }),
            }),
          );
      });
    } else if (ty === "mathBlock") {
      // Centrada, i amb el número a la dreta si en té: (1), (2)…
      const eq = ommlRun(n) ?? new TextRun({ text: String(n.attrs.latex ?? ""), italics: true });
      const num = n.attrs.label ? eqNums.get(String(n.attrs.label)) : undefined;
      const W = Math.round(box.contentW * 15);
      children.push(
        num
          ? new Paragraph({ tabStops: [{ type: TabStopType.CENTER, position: Math.round(W / 2) }, { type: TabStopType.RIGHT, position: W }], spacing: { before: Math.round(after / 2), after }, children: [new TextRun("\t"), eq, new TextRun(`\t(${num})`)] })
          : new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: Math.round(after / 2), after }, children: [eq] }),
      );
    } else if (ty === "codeBlock" && diagrams.get(n.textContent)) {
      const im = diagrams.get(n.textContent)!;
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after }, children: [new ImageRun({ type: im.type, data: im.data, transformation: { width: Math.round(im.w), height: Math.round(im.h) } })] }));
    } else if (ty === "codeBlock") {
      const lines = n.textContent.split("\n");
      children.push(
        new Paragraph({
          shading: { type: ShadingType.CLEAR, color: "auto", fill: "F5F0E7" },
          spacing: { line: 276 },
          children: lines.map((l, i) => new TextRun({ text: l, font: MONO, size: Math.round(size * 0.82), break: i ? 1 : undefined })),
        }),
      );
    } else if (ty === "horizontalRule") {
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: "D2C6B3", space: 1 } }, indent: { left: Math.round(box.contentW * 0.3 * 15), right: Math.round(box.contentW * 0.3 * 15) }, children: [] }));
    } else if (ty === "pageBreak") {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    } else if (ty === "table") {
      const rows: TableRow[] = [];
      n.forEach((row, _o, ri) => {
        const cells: TableCell[] = [];
        let header = false;
        row.forEach((cell) => {
          header = header || cell.type.name === "tableHeader";
          const paras: Paragraph[] = [];
          cell.forEach((p) => paras.push(new Paragraph({ alignment: alignOf(cell.attrs.align), spacing: { after: 0 }, children: inline(p, cell.type.name === "tableHeader" ? { bold: true } : {}) })));
          cells.push(
            new TableCell({
              children: paras.length ? paras : [new Paragraph("")],
              shading: cell.type.name === "tableHeader" ? { type: ShadingType.CLEAR, color: "auto", fill: cfg.thbg.replace("#", "").toUpperCase() } : undefined,
              margins: { top: 60, bottom: 60, left: 110, right: 110 },
            }),
          );
        });
        rows.push(new TableRow({ children: cells, tableHeader: header && ri === 0, cantSplit: true }));
      });
      const line = { style: BorderStyle.SINGLE, size: 4, color: "DCD2C1" };
      children.push(new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE }, borders: { top: line, bottom: line, left: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" }, right: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" }, insideHorizontal: line, insideVertical: { style: BorderStyle.SINGLE, size: 4, color: "ECE5D8" } } }));
      children.push(new Paragraph({ children: [] }));
    } else if (ty === "image") {
      children.push(imageParagraph(String(n.attrs.src), n.attrs.width ? Number(n.attrs.width) : null, n.attrs.align, box.contentH, !!n.attrs.wrap && n.attrs.align !== "center"));
    } else if (ty === "signature") {
      const a = n.attrs;
      const al = alignOf(a.align) ?? AlignmentType.LEFT;
      children.push(imageParagraph(String(a.src), Number(a.width ?? 40), a.align, 30 * (96 / 25.4)));
      const place = [a.place, a.date ? new Date(`${a.date}T12:00`).toLocaleDateString(locale(), { day: "numeric", month: "long", year: "numeric" }) : ""].filter(Boolean).join(", ");
      const lines = [a.name ? { text: String(a.name), bold: true } : null, a.role ? { text: String(a.role) } : null, place ? { text: place } : null].filter(Boolean) as { text: string; bold?: boolean }[];
      lines.forEach((l, i) =>
        children.push(
          new Paragraph({
            alignment: al,
            spacing: { after: i === lines.length - 1 ? after : 0 },
            border: i === 0 ? { top: { style: BorderStyle.SINGLE, size: 4, color: "8C8478", space: 4 } } : undefined,
            children: [new TextRun({ text: l.text, bold: l.bold, size: Math.round(size * 0.85) })],
          }),
        ),
      );
    } else if (ty === "caption") {
      const kind = n.attrs.kind === "tbl" ? "tbl" : "fig";
      const num = ++capSeq[kind];
      children.push(new Paragraph({ style: "Caption", alignment: AlignmentType.CENTER, spacing: { after }, children: [new TextRun({ text: `${capWord(kind)} ${num}. `, bold: true, italics: true, size: Math.round(size * 0.9) }), ...inline(n, { italics: true, size: Math.round(size * 0.9) })] }));
    } else if (ty === "captionList") {
      const kind = n.attrs.kind === "tbl" ? "tbl" : "fig";
      children.push(new Paragraph({ style: "InkfoldBlockTitle", children: [new TextRun(kind === "fig" ? t("Índex de figures") : t("Índex de taules"))] }));
      const right = Math.round(box.contentW * 15);
      for (const e of capAll.filter((x) => x.kind === kind)) {
        const pg = input.pageOf ? String((input.pageOf[e.index] ?? 0) + 1) : "";
        children.push(new Paragraph({ tabStops: [{ type: TabStopType.RIGHT, position: right, leader: "dot" }], spacing: { after: Math.round(after * 0.4) }, children: [new TextRun(`${capWord(kind)} ${e.num}. ${e.text}`), ...(pg ? [new TextRun({ text: `\t${pg}` })] : [])] }));
      }
    } else if (ty === "toc") {
      const levels = Number(n.attrs.levels) || 3;
      children.push(new Paragraph({ style: "InkfoldBlockTitle", children: [new TextRun(t("Índex"))] }));
      const entries = tocEntries(doc, levels).map((e) => ({
        title: (cfg.hnum && e.num ? `${e.num} ` : "") + e.text,
        level: e.level,
        page: input.pageOf ? (input.pageOf[e.index] ?? 0) + 1 : undefined,
        href: `sec-${e.index}`,
      }));
      children.push(new TableOfContents(t("Índex"), { hyperlink: true, headingStyleRange: `1-${levels}`, cachedEntries: entries, beginDirty: true }));
    } else if (ty === "bibliography") {
      const refs = bibRefs(doc);
      const numbered = isNumeric(citeStyleNow());
      children.push(new Paragraph({ style: "InkfoldBlockTitle", children: [new TextRun(t("Bibliografia"))] }));
      refs.forEach((r, k) => {
        const segs = entryOf(r).map((s) => new TextRun({ text: s.t, italics: s.i }));
        children.push(
          new Paragraph({
            indent: { left: 720, hanging: 720 },
            spacing: { after: Math.round(after * 0.6) },
            children: numbered ? [new TextRun({ text: `[${k + 1}]\t` }), ...segs] : segs,
            tabStops: numbered ? [{ type: "left", position: 720 }] : undefined,
          }),
        );
      });
    }
    else if (ty === "columns") {
      // Una taula sense vores d'una fila, amb una cel·la per columna.
      const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
      const cells: TableCell[] = [];
      n.forEach((col) => {
        const saved = children;
        children = [];
        col.forEach((c) => block(c, -1));
        const kids = children.filter((k): k is Paragraph | Table => !(k instanceof TableOfContents));
        children = saved;
        cells.push(new TableCell({ children: kids.length ? kids : [new Paragraph("")], borders: { top: none, bottom: none, left: none, right: none }, margins: { left: 0, right: 240 } }));
      });
      children.push(new Table({ rows: [new TableRow({ children: cells, cantSplit: true })], width: { size: 100, type: WidthType.PERCENTAGE }, borders: { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none } }));
    }
    // Les notes lliures (ancorades al full) no tenen equivalent al flux de Word: no s'exporten.
  };
  doc.forEach((n, _o, i) => {
    if (freeImgs.length && n.type.name !== "freeBox") freeAnchor(input.pageOf ? (input.pageOf[i] ?? 0) + 1 : 1);
    block(n, i);
  });

  /* ---------- Capçalera i peu ---------- */
  const hf = (tpl: string) => {
    const parts: (string | (typeof PageNumber)[keyof typeof PageNumber])[] = [];
    const re = /\{(n|pàgina|pagina|N|total|title|títol|titol)\}/g;
    let last = 0;
    for (let m = re.exec(tpl); m; m = re.exec(tpl)) {
      if (m.index > last) parts.push(tpl.slice(last, m.index));
      const k = m[1];
      parts.push(k === "n" || k.startsWith("p") ? PageNumber.CURRENT : k === "N" || k === "total" ? PageNumber.TOTAL_PAGES : title || t("Sense títol"));
      last = m.index + m[0].length;
    }
    if (last < tpl.length) parts.push(tpl.slice(last));
    return parts;
  };
  const hfPara = (tpl: string, align: (typeof AlignmentType)[keyof typeof AlignmentType]) =>
    new Paragraph({ alignment: align, children: [new TextRun({ children: hf(tpl), font: "Instrument Sans", size: 17, color: "6F6457" })] });
  const header = input.headers && cfg.header ? new Header({ children: [hfPara(cfg.header, AlignmentType.LEFT)] }) : undefined;
  const footer = input.headers && cfg.footer ? new Footer({ children: [hfPara(cfg.footer, AlignmentType.CENTER)] }) : undefined;

  /* ---------- Document ---------- */
  const lvl = (i: number, ordered: boolean) => ({
    level: i,
    format: ordered ? LevelFormat.DECIMAL : LevelFormat.BULLET,
    text: ordered ? `%${i + 1}.` : ["•", "◦", "▪"][i % 3],
    alignment: AlignmentType.LEFT,
    style: { paragraph: { indent: { left: 720 * (i + 1) - 360, hanging: 360 } } },
  });
  const heading = (em: number, before: number, aft: number) => ({
    run: { font: hfont, size: Math.round(size * em), bold: true, color: hex(cfg.hcolor) },
    paragraph: { spacing: { before: Math.round(cfg.pt * before * 20), after: Math.round(cfg.pt * aft * 20), line: Math.round(1.2 * 240) }, keepNext: true, keepLines: true },
  });
  const sizeTw = { w: Math.round((box.W / (96 / 25.4)) * TW_PER_MM), h: Math.round((box.H / (96 / 25.4)) * TW_PER_MM) };

  const document_ = new Document({
    title,
    creator: "",
    features: { updateFields: true },
    styles: {
      default: {
        document: { run: { font, size, color: hex(cfg.color) }, paragraph: { spacing: { after, line } } },
        heading1: heading(1.75, 0.6, 0.35),
        heading2: heading(1.42, 0.85, 0.3),
        heading3: heading(1.14, 0.65, 0.25),
        title: { run: { font: hfont, size: Math.round(size * 2.1), bold: true, color: hex(cfg.tcolor || cfg.hcolor) }, paragraph: { spacing: { after: Math.round(cfg.pt * 0.9 * 20) } } },
      },
      paragraphStyles: [
        { id: "InkfoldBlockTitle", name: t("Títol de bloc"), basedOn: "Normal", next: "Normal", run: { font: hfont, size: Math.round(size * 1.25), bold: true, color: hex(cfg.hcolor) }, paragraph: { spacing: { after: Math.round(cfg.pt * 0.5 * 20) }, keepNext: true } },
      ],
    },
    numbering: {
      config: [
        { reference: "bul", levels: Array.from({ length: 9 }, (_, i) => lvl(i, false)) },
        { reference: "num", levels: Array.from({ length: 9 }, (_, i) => lvl(i, true)) },
      ],
    },
    footnotes,
    comments: { children: comments },
    sections: [
      {
        properties: {
          titlePage: cfg.firstNoHeader,
          // Columnes de diari: Word les fa igual (el text passa sol d'una columna a l'altra).
          column: cfg.cols > 1 ? { count: cfg.cols, space: Math.round(cfg.cgap * TW_PER_MM), equalWidth: true } : undefined,
          page: {
            // A l'horitzontal, docx vol l'amplada i l'alçada del full en vertical i la gira ell.
            size: cfg.orient === "h" ? { width: sizeTw.h, height: sizeTw.w, orientation: PageOrientation.LANDSCAPE } : { width: sizeTw.w, height: sizeTw.h, orientation: PageOrientation.PORTRAIT },
            margin: {
              top: Math.round(cfg.m.t * TW_PER_MM),
              bottom: Math.round(cfg.m.b * TW_PER_MM),
              left: Math.round(cfg.m.l * TW_PER_MM),
              right: Math.round(cfg.m.r * TW_PER_MM),
              header: Math.round(cfg.m.t * 0.42 * TW_PER_MM),
              footer: Math.round(cfg.m.b * 0.38 * TW_PER_MM),
            },
          },
        },
        headers: header ? { default: header, first: cfg.firstNoHeader ? new Header({ children: [] }) : header } : undefined,
        footers: footer ? { default: footer, first: footer } : undefined,
        children: [...(cfg.showTitle ? [new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(title || t("Sense títol"))] })] : []), ...children],
      },
    ],
  });
  return Packer.toBase64String(document_);
}
