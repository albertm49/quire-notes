// @vitest-environment happy-dom
import { Editor } from "@tiptap/core";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { describe, expect, it } from "vitest";
import { chartToText, niceScale, parseChart, parseNum, renderChart } from "../chart";

describe("gràfics", () => {
  it("llegeix números escrits de moltes maneres", () => {
    expect(parseNum("3,5")).toBe(3.5);
    expect(parseNum("1.234,5")).toBe(1234.5);
    expect(parseNum("1,234.5")).toBe(1234.5);
    expect(parseNum("40 %")).toBe(40);
    expect(parseNum("−2")).toBe(-2);
    expect(parseNum("")).toBeNull();
    expect(parseNum("abc")).toBeNull();
  });

  it("llegeix opcions, capçalera i sèries (tabuladors, punts i comes o comes)", () => {
    const s = parseChart("type: line\ntitle: Vendes\ny: €\nMes\t2025\t2026\nGener\t10\t12\nFebrer\t8,5\t");
    if ("error" in s) throw new Error(s.error);
    expect(s.type).toBe("line");
    expect(s.title).toBe("Vendes");
    expect(s.labels).toEqual(["Gener", "Febrer"]);
    expect(s.series.map((x) => x.name)).toEqual(["2025", "2026"]);
    expect(s.series[0].values).toEqual([10, 8.5]);
    expect(s.series[1].values).toEqual([12, null]);
    const c = parseChart('Ciutat,Habitants\n"Barcelona, ciutat",1600000\nGirona,100000');
    if ("error" in c) throw new Error(c.error);
    expect(c.labels[0]).toBe("Barcelona, ciutat");
    const sc = parseChart("A;1\nB;2");
    if ("error" in sc) throw new Error(sc.error);
    expect(sc.series[0].values).toEqual([1, 2]);
  });

  it("dona errors entenedors", () => {
    expect("error" in parseChart("")).toBe(true);
    expect("error" in parseChart("type: radar\nA\t1")).toBe(true);
    expect("error" in parseChart("nom\nA\nB")).toBe(true);
    expect("error" in renderChart("type: pie\nA\t-1\nB\t0")).toBe(true);
  });

  it("el text desat es torna a llegir igual", () => {
    const s = parseChart("type: hbar\ntitle: T\nx: Fase\nFase\tHores\tDies\nA\t1\t2\nB\t3\t");
    if ("error" in s) throw new Error(s.error);
    const again = parseChart(chartToText(s));
    expect(again).toEqual(s);
  });

  it("l'escala té números rodons i inclou el zero", () => {
    expect(niceScale(3, 117)).toEqual({ lo: 0, hi: 125, step: 25 });
    expect(niceScale(-30, 40).lo).toBeLessThanOrEqual(-30);
    expect(niceScale(5, 5).lo).toBe(0);
  });

  it("dibuixa cada tipus sense errors i escapa el text", () => {
    for (const ty of ["bar", "hbar", "line", "pie", "donut"]) {
      const r = renderChart(`type: ${ty}\ntitle: <b>&\nCat\tS1\tS2\nA\t10\t4\nB\t-3\t8\nC\t25\t2`);
      if (!("svg" in r)) throw new Error(r.error);
      expect(r.svg.startsWith("<svg")).toBe(true);
      expect(r.svg).not.toContain("<b>");
      expect(r.svg).toContain("&lt;b&gt;&amp;");
      expect(r.svg).not.toMatch(/NaN|undefined|Infinity/);
    }
  });

  it("els sectors de més s'ajunten a «Altres»", () => {
    const rows = Array.from({ length: 12 }, (_, i) => `C${i}\t${i + 1}`).join("\n");
    const r = renderChart(`type: pie\n${rows}`);
    if (!("svg" in r)) throw new Error(r.error);
    expect((r.svg.match(/<path /g) || []).length).toBe(8);
    expect(r.svg).toContain("Altres");
  });

  it("el bloc es desa igual al fitxer (amb els tabuladors)", () => {
    const md = "```chart\ntype: pie\nRisc\tPes\nTempestes\t42\nErosió\t28\n```";
    const e = new Editor({ extensions: [StarterKit, Markdown] });
    e.commands.setContent(md, { contentType: "markdown" });
    expect(e.getMarkdown().trim()).toBe(md);
    e.destroy();
  });
});
