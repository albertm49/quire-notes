// @vitest-environment happy-dom
import { Editor } from "@tiptap/core";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { describe, expect, it } from "vitest";
import { PageBreak } from "../../editor/pagebreak";
import { WikiLink } from "../../editor/wikilink";
import { parseDoc, serializeDoc } from "../doc";
import { DEFAULT_PAGE, GAP, fillTokens, headerText, layoutBlocks, normHex, pageBox, readPage, spacersFor, TEMPLATES } from "../page";

describe("Colors en hexadecimal", () => {
  it("accepta les formes habituals i normalitza", () => {
    expect(normHex("#47705F")).toBe("#47705f");
    expect(normHex("47705f")).toBe("#47705f");
    expect(normHex("#476")).toBe("#447766");
    expect(normHex(" #ABC ")).toBe("#aabbcc");
  });
  it("rebutja el que no és un color", () => {
    for (const v of ["", "#12", "#12345", "#1234567", "#GGGGGG", "verd", null, 42]) expect(normHex(v)).toBeNull();
  });
});

describe("Estils de pàgina al frontmatter", () => {
  it("sense `page:` fa servir els valors per defecte", () => {
    expect(readPage(undefined)).toEqual(DEFAULT_PAGE);
    expect(readPage({ tcolor: "#78363E" }).tcolor).toBe("#78363e");
    expect(readPage({ tcolor: "vermell" }).tcolor).toBe("");
  });
  it("aplica la plantilla i respecta els valors propis", () => {
    const p = readPage({ tpl: "Informe", color: "#1F2A37", m: { t: 40 } });
    expect(p.font).toBe(TEMPLATES.Informe.font);
    expect(p.color).toBe("#1f2a37");
    expect(p.m).toEqual({ ...TEMPLATES.Informe.m, t: 40 });
  });
  it("tolera valors escrits malament a mà", () => {
    const p = readPage({ size: "A3", orient: "x", m: { t: 2, l: "30" }, pt: "molt", color: "vermell", font: "Comic'; } body { x" });
    expect(p.size).toBe("A4");
    expect(p.orient).toBe("v");
    expect(p.m.t).toBe(DEFAULT_PAGE.m.t);
    expect(p.m.l).toBe(30);
    expect(p.pt).toBe(DEFAULT_PAGE.pt);
    expect(p.color).toBe(DEFAULT_PAGE.color);
    expect(p.font).toBe(DEFAULT_PAGE.font);
    // Un nom net es manté encara que no sigui de les incloses: pot ser una d'importada de Google Fonts.
    expect(readPage({ font: "Lato", hfont: "Times New Roman" })).toMatchObject({ font: "Lato", hfont: "Times New Roman" });
  });
  it("es desa i es torna a llegir igual", () => {
    const cfg = { ...readPage({ tpl: "Carta" }), hcolor: "#8a6e93" };
    const src = serializeDoc({ title: "Carta", page: cfg }, "Hola");
    expect(readPage(parseDoc(src).front.page)).toEqual(cfg);
  });
  it("calcula la mida del full i gira en horitzontal", () => {
    const v = pageBox(DEFAULT_PAGE);
    const h = pageBox({ ...DEFAULT_PAGE, orient: "h" });
    expect(Math.round(v.W)).toBe(794);
    expect(Math.round(v.H)).toBe(1123);
    expect(h.W).toBeCloseTo(v.H);
  });
  it("omple capçaleres i peus", () => {
    expect(fillTokens("Pàgina {n} de {N} · {title}", 2, 5, "Informe")).toBe("Pàgina 2 de 5 · Informe");
    expect(headerText({ ...DEFAULT_PAGE, firstNoHeader: true }, 0, 3, "X")).toBe("");
    expect(headerText({ ...DEFAULT_PAGE, firstNoHeader: true }, 1, 3, "X")).toBe("X");
  });
});

describe("Paginació", () => {
  const P = (h: number) => ({ h });
  const H = (h: number) => ({ h, keepWithNext: true });
  const BR = { h: 0, brk: true };

  it("posa els blocs seguits mentre hi caben", () => {
    const l = layoutBlocks([P(300), P(300), P(300)], 1000);
    expect(l.pageOf).toEqual([0, 0, 0]);
    expect(l.pages).toBe(1);
  });
  it("passa sencer a la pàgina següent el bloc que no hi cap", () => {
    const l = layoutBlocks([P(600), P(500), P(200)], 1000);
    expect(l.pageOf).toEqual([0, 1, 1]);
    expect(l.used).toEqual([600, 700]);
  });
  it("compta l'espai del títol a la primera pàgina", () => {
    expect(layoutBlocks([P(800)], 1000, 300).pageOf).toEqual([1]);
  });
  it("no deixa un títol sol al final d'una pàgina", () => {
    const l = layoutBlocks([P(800), H(60), P(300)], 1000);
    expect(l.pageOf).toEqual([0, 1, 1]);
    expect(l.used[0]).toBe(800);
  });
  it("si la pàgina només té títols, no els mou (evita pàgines buides)", () => {
    const l = layoutBlocks([H(60), P(1200)], 1000);
    expect(l.pageOf).toEqual([0, 1]);
  });
  it("un salt manual comença full nou; diversos seguits en fan un; al final no crea pàgina; al començament deixa la portada", () => {
    expect(layoutBlocks([P(100), BR, P(100)], 1000).pageOf).toEqual([0, 0, 1]);
    expect(layoutBlocks([P(100), BR, BR, P(100)], 1000).pages).toBe(2);
    expect(layoutBlocks([P(100), BR], 1000).pages).toBe(1);
    // Al començament sí que en fa: la primera pàgina queda per a una portada (formes lliures), com a Word.
    expect(layoutBlocks([BR, P(100)], 1000).pages).toBe(2);
  });
  it("els espais deixen cada bloc a la zona d'escriptura del full següent", () => {
    const box = { H: 1100, contentH: 1000, m: { t: 60, b: 40 } };
    const blocks = [P(600), P(500), BR, P(100)];
    const l = layoutBlocks(blocks, box.contentH);
    const sp = spacersFor(l, box, blocks);
    expect(sp).toEqual([
      { index: 1, height: 400 + 40 + GAP + 60, manual: false },
      { index: 3, height: 500 + 40 + GAP + 60, manual: true },
    ]);
    // Comprovació geomètrica: el bloc 1 comença al marge superior del full 2.
    const top1 = 60 + 600 + sp[0].height;
    expect(top1).toBe(box.H + GAP + 60);
  });
});

describe("Salt de pàgina en Markdown", () => {
  const rt = (md: string) => {
    const e = new Editor({ extensions: [StarterKit.configure({ underline: false }), WikiLink, PageBreak, Markdown] });
    e.commands.setContent(md, { contentType: "markdown" });
    const out = { md: e.getMarkdown(), types: [] as string[] };
    e.state.doc.forEach((n) => out.types.push(n.type.name));
    e.destroy();
    return out;
  };
  it("es llegeix com a bloc i es desa igual", () => {
    const r = rt("Abans\n\n---pagebreak---\n\nDesprés");
    expect(r.types).toEqual(["paragraph", "pageBreak", "paragraph"]);
    expect(r.md).toContain("---pagebreak---");
    expect(rt(r.md).md).toBe(r.md);
  });
  it("no confon el separador normal amb un salt", () => {
    expect(rt("A\n\n---\n\nB").types).toEqual(["paragraph", "horizontalRule", "paragraph"]);
  });
});

describe("Paràgrafs i llistes partits entre pàgines", () => {
  // Paràgraf de n línies de 20 px, amb 10 px d'espai a sota.
  const para = (n: number, lh = 20) => ({ h: n * lh + 10, lines: Array.from({ length: n }, (_, i) => (i + 1) * lh), minLines: 2 });
  const P = (h: number) => ({ h });

  it("parteix un paràgraf que no hi cap per la línia que toca", () => {
    const l = layoutBlocks([P(900), para(10)], 1000);
    expect(l.pageOf).toEqual([0, 0]);
    expect(l.splits).toEqual([{ index: 1, line: 5, page: 1 }]);
    expect(l.used).toEqual([1000, 5 * 20 + 10]);
  });
  it("deixa almenys dues línies a cada costat", () => {
    // Només hi cabria 1 línia: el paràgraf passa sencer.
    expect(layoutBlocks([P(975), para(10)], 1000).splits).toEqual([]);
    expect(layoutBlocks([P(975), para(10)], 1000).pageOf).toEqual([0, 1]);
    // Hi cabrien 9 de 10: en deixa 8 perquè no quedi una sola línia al full següent.
    const l = layoutBlocks([P(800), para(10)], 1000);
    expect(l.splits).toEqual([{ index: 1, line: 8, page: 1 }]);
  });
  it("un paràgraf més llarg que un full es parteix diverses vegades", () => {
    const l = layoutBlocks([para(120)], 1000);
    expect(l.splits.map((s) => s.page)).toEqual([1, 2]);
    expect(l.splits[0].line).toBe(50);
    expect(l.pages).toBe(3);
  });
  it("les llistes es parteixen entre elements", () => {
    const list = { h: 310, lines: [100, 200, 300], minLines: 1 };
    const l = layoutBlocks([P(780), list], 1000);
    expect(l.splits).toEqual([{ index: 1, line: 2, page: 1 }]);
  });
  it("el títol es queda amb el paràgraf partit i el bloc següent no rep cap espai de més", () => {
    const blocks = [P(700), { h: 50, keepWithNext: true }, para(15), P(100)];
    const l = layoutBlocks(blocks, 1000);
    expect(l.pageOf).toEqual([0, 0, 0, 1]);
    expect(l.splits).toEqual([{ index: 2, line: 12, page: 1 }]);
    const sp = spacersFor(l, { H: 1100, contentH: 1000, m: { t: 60, b: 40 } }, blocks);
    expect(sp).toEqual([]);
  });
});

describe("Taules partides", () => {
  // Capçalera de 30 px i files de 40 px, amb 10 px d'espai a sota.
  const table = (rows: number) => ({ h: 30 + rows * 40 + 10, lines: [30, ...Array.from({ length: rows }, (_, i) => 30 + (i + 1) * 40)], minLines: 1, minFirst: 2, repeatHead: 30 });
  it("es parteix per files i la continuació compta la capçalera repetida", () => {
    const l = layoutBlocks([{ h: 800 }, table(10)], 1000);
    // Hi caben la capçalera i 4 files (30 + 160 = 190 ≤ 200).
    expect(l.splits).toEqual([{ index: 1, line: 5, page: 1 }]);
    expect(l.used[1]).toBe(30 + 6 * 40 + 10);
  });
  it("no deixa mai la capçalera sola al final d'un full", () => {
    const l = layoutBlocks([{ h: 950 }, table(10)], 1000);
    expect(l.splits).toEqual([]);
    expect(l.pageOf).toEqual([0, 1]);
  });
  it("una taula molt llarga es parteix en diversos fulls", () => {
    const l = layoutBlocks([table(60)], 1000);
    expect(l.splits.map((s) => s.page)).toEqual([1, 2]);
    // Primer full: capçalera + 24 files (30 + 960 = 990). Segon: capçalera + 24 més.
    expect(l.splits.map((s) => s.line)).toEqual([25, 49]);
  });
});

describe("Notes al peu a la paginació", () => {
  // Paràgraf de n línies de 20 px; `notes` són [línia, alçada].
  const Pn = (n: number, notes: [number, number][] = [], id0 = 0) => ({
    h: n * 20,
    lines: Array.from({ length: n }, (_, i) => (i + 1) * 20),
    minLines: 2,
    notes: notes.map(([line, h], k) => ({ id: id0 + k, line, h })),
  });
  it("la nota va al full de la seva crida i hi resta espai", () => {
    // 1000 px de full: 40 línies (800) + una nota de 100 + ratlla de 20 = 920: hi cap.
    const l = layoutBlocks([Pn(40, [[5, 100]])], 1000, 0, 20);
    expect(l.pages).toBe(1);
    expect(l.notePage[0]).toBe(0);
    expect(l.notesH[0]).toBe(100);
  });
  it("si la nota no hi cap, el bloc es parteix abans perquè hi càpiga", () => {
    // 45 línies (900) + nota de 100 a la línia 2 + ratlla: no cap tot; ha de quedar espai per a la nota.
    const l = layoutBlocks([Pn(45, [[2, 100]])], 1000, 0, 20);
    expect(l.pages).toBe(2);
    expect(l.notePage[0]).toBe(0);
    expect(l.used[0] + l.notesH[0] + 20).toBeLessThanOrEqual(1000.5);
    // Hi caben 44 línies, però n'han de quedar com a mínim 2 al full següent: 43.
    expect(l.splits[0].line).toBe(43);
  });
  it("una nota cridada al final passa al full següent amb la seva línia", () => {
    // La crida és a l'última línia que hi cabria: la línia i la nota passen juntes al full següent.
    const l = layoutBlocks([Pn(60, [[48, 100]])], 1000, 0, 20);
    expect(l.notePage[0]).toBe(1);
    expect(l.splits[0].line).toBeLessThanOrEqual(48);
    expect(l.used[1] + l.notesH[1] + 20).toBeLessThanOrEqual(1000.5);
  });
  it("un bloc que no es parteix baixa sencer amb les seves notes", () => {
    const img = { h: 500, notes: [{ id: 0, line: -1, h: 90 }] };
    const l = layoutBlocks([Pn(20), img], 1000, 0, 20);
    // 400 + 500 = 900 cabria sense nota, però amb 90 + 20 de ratlla (1010) no.
    expect(l.pageOf[1]).toBe(1);
    expect(l.notePage[0]).toBe(1);
  });
  it("sense notes, el resultat és el mateix que abans", () => {
    const a = layoutBlocks([Pn(30), Pn(30)], 1000, 0, 20);
    expect(a.notesH.every((h) => h === 0)).toBe(true);
    expect(a.pages).toBe(2);
  });
});
