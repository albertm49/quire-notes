import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { buildAnnotatedPdf, pdfPoint, readMarks, simplify, wrapLines, type Mark } from "../pdfMarks";
import { linesToMarkdown, type Line } from "../pdfToMd";

describe("Anotacions de PDF", () => {
  it("llegeix només les anotacions vàlides", () => {
    const ms = readMarks([
      { kind: "text", id: "a", page: 1, x: 0.1, y: 0.2, w: 0.3, text: "Hola", size: 0.02, color: "#c43d3d" },
      { kind: "text", page: 1, x: "x", y: 0.2, w: 0.3, text: "dolent", size: 0.02 },
      { kind: "ink", id: "b", page: 2, color: "#zzzzzz", width: 0.003, points: [[0.1, 0.1], [0.2, 0.2]] },
      { kind: "ink", page: 2, width: 0.003, points: [[0.1, 0.1]] },
      { kind: "sign", id: "c", page: 1, x: 0.4, y: 0.5, w: 0.2, h: 0.05, src: "adjunts/f.png" },
      { kind: "sign", page: 0, x: 0.4, y: 0.5, w: 0.2, h: 0.05, src: "f.png" },
      "res",
    ]);
    expect(ms.map((m) => m.id)).toEqual(["a", "b", "c"]);
    expect((ms[1] as { color: string }).color).toBe("#1f2a44");
  });

  it("simplifica els traços sense perdre la forma", () => {
    const line = Array.from({ length: 50 }, (_, i) => [i / 100, i / 100] as [number, number]);
    expect(simplify(line)).toEqual([[0, 0], [0.49, 0.49]]);
    const corner: [number, number][] = [[0, 0], [0.25, 0], [0.5, 0], [0.5, 0.25], [0.5, 0.5]];
    expect(simplify(corner)).toEqual([[0, 0], [0.5, 0], [0.5, 0.5]]);
    const circle = Array.from({ length: 41 }, (_, i) => [0.5 + 0.1 * Math.cos((i / 40) * 2 * Math.PI), 0.5 + 0.1 * Math.sin((i / 40) * 2 * Math.PI)] as [number, number]);
    expect(simplify(circle).length).toBeGreaterThan(8);
  });

  it("passa punts de la pàgina al PDF, també amb pàgines girades", () => {
    const g = { x: 0, y: 0, width: 600, height: 800, rotation: 0 };
    expect(pdfPoint(g, 0, 0)).toEqual([0, 800]);
    expect(pdfPoint(g, 1, 1)).toEqual([600, 0]);
    // Girada 90°: el racó de dalt a la dreta que es veu és l'origen de dalt a l'esquerra del PDF.
    expect(pdfPoint({ ...g, rotation: 90 }, 1, 0)).toEqual([0, 800]);
    expect(pdfPoint({ ...g, rotation: 180 }, 0, 0)).toEqual([600, 0]);
  });

  it("talla el text en línies", () => {
    expect(wrapLines("una frase força llarga\nsegona", 10, (s) => s.length)).toEqual(["una frase", "força", "llarga", "segona"]);
  });

  it("escriu les anotacions dins d'un PDF nou que es pot tornar a obrir", async () => {
    const src = await PDFDocument.create();
    const f = await src.embedFont(StandardFonts.Helvetica);
    src.addPage([595, 842]).drawText("Hola", { x: 50, y: 780, size: 12, font: f });
    src.addPage([842, 595]);
    const original = await src.save();
    const png1px = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
    const marks: Mark[] = [
      { kind: "text", id: "t", page: 1, x: 0.1, y: 0.1, w: 0.4, text: "Revisat per l'Albert — ✓ correcte", size: 0.02, color: "#c43d3d" },
      { kind: "ink", id: "i", page: 2, color: "#2f6fd6", width: 0.003, points: [[0.1, 0.1], [0.5, 0.5], [0.6, 0.2]] },
      { kind: "sign", id: "s", page: 1, x: 0.6, y: 0.8, w: 0.25, h: 0.05, src: "adjunts/f.png" },
      { kind: "text", id: "x", page: 9, x: 0.1, y: 0.1, w: 0.4, text: "pàgina que no existeix", size: 0.02, color: "#111111" },
    ];
    const out = await buildAnnotatedPdf(
      original,
      [
        { id: "h", page: 1, rects: [[0.08, 0.06, 0.1, 0.02]], text: "Hola", color: "#ffe58a" },
        { id: "u", page: 1, rects: [[0.08, 0.06, 0.1, 0.02]], text: "Hola", color: "#c43d3d", style: "under" },
      ],
      marks,
      new Map([["adjunts/f.png", png1px]]),
    );
    const again = await PDFDocument.load(out);
    expect(again.getPageCount()).toBe(2);
    expect(out.length).toBeGreaterThan(original.length);
    // L'original no es toca.
    expect((await PDFDocument.load(original)).getPageCount()).toBe(2);
  });
});

const L = (page: number, y: number, s: string, o: Partial<Line> = {}): Line => ({ page, x: 72, y, w: o.w ?? s.length * 5.5, size: 11, pageH: 842, runs: [{ s }], ...o });

describe("De PDF a Markdown", () => {
  it("refà títols, paràgrafs, llistes i paraules partides, i treu capçaleres i números de pàgina", () => {
    const lines: Line[] = [];
    for (let p = 1; p <= 3; p++) {
      lines.push(L(p, 40, "Revista de Geografia · vol. 12", { size: 9 }));
      lines.push(L(p, 815, String(p), { size: 9 }));
    }
    lines.push(
      L(1, 120, "Adaptació costanera", { size: 20 }),
      L(1, 160, "1. Introducció", { size: 14 }),
      L(1, 190, "Les comunitats de la costa han de fer front a les tempestes i a l'ero-", { w: 400 }),
      L(1, 204, "sió cada any, i per això calen mesures noves.", { w: 260 }),
      L(1, 225, "Un segon paràgraf comença aquí i segueix una mica més enllà del marge.", { w: 400 }),
      L(1, 239, "I s'acaba en aquesta línia.", { w: 150 }),
      L(1, 260, "• Restaurar les dunes", { w: 120 }),
      L(1, 274, "• Avisos primerencs", { w: 110 }),
      { ...L(2, 120, "Un text "), runs: [{ s: "Un text " }, { s: "important", bold: true }, { s: " i " }, { s: "subtil", italic: true }, { s: "." }], w: 400 },
      L(3, 120, "Preu: 5 * 3 = 15 [aprox]", { w: 400 }),
      L(3, 140, "2.1 Mètode de mostreig", { w: 120 }),
      L(3, 154, "Vam triar 40 municipis a l'atzar.", { w: 200 }),
      L(3, 168, "J. & WREFORD, A. 2009. Are there limits?", { w: 400 }),
    );
    const md = linesToMarkdown(lines, 3);
    expect(md).toContain("# Adaptació costanera");
    expect(md).toContain("## 1. Introducció");
    expect(md).toContain("a les tempestes i a l'erosió cada any, i per això calen mesures noves.\n\nUn segon paràgraf");
    expect(md).toContain("- Restaurar les dunes\n- Avisos primerencs");
    expect(md).toContain("Un text **important** i *subtil*.");
    expect(md).toContain("Preu: 5 \\* 3 = 15 \\[aprox\\]");
    expect(md).toContain("## 2.1 Mètode de mostreig\n\nVam triar");
    expect(md).not.toContain("1. & WREFORD");
    expect(md).not.toContain("Revista de Geografia");
    expect(md).not.toMatch(/^\d+$/m);
  });

  it("treu els números de línia del marge d'un manuscrit", () => {
    const lines: Line[] = [];
    for (let i = 0; i < 8; i++) {
      lines.push(L(1, 100 + i * 14, `línia ${i} del text que continua sense punt`, { w: 400 }));
      lines.push({ ...L(1, 100 + i * 14, String(i + 1)), x: 40, w: 6 });
    }
    const md = linesToMarkdown(lines, 1);
    expect(md).not.toMatch(/^\d+$/m);
    expect(md).toContain("línia 0 del text que continua sense punt línia 1");
  });

  it("un PDF sense text no dona res", () => {
    expect(linesToMarkdown([], 4)).toBe("");
  });
});
