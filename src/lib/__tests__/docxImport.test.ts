// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { docxToMarkdown, htmlToMarkdown, placeImages } from "../docxImport";

const buf = (f: string) => {
  const b = readFileSync(`src/lib/__tests__/fixtures/${f}`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};

describe("Importar Word", () => {
  it("colors del text i ressaltats", async () => {
    const r = await docxToMarkdown(buf("colors.docx"));
    expect(r.markdown.trim()).toBe('Text <span style="color:#b06c62">vermell</span> i <mark style="background:#f3de9c">ressaltat</mark> i <span style="color:#5f7896">**blau negreta**</span>.');
  });
  it("títols, format, llistes, enllaços i taules", async () => {
    const r = await docxToMarkdown(buf("simple.docx"));
    expect(r.title).toBe("Informe trimestral");
    expect(r.markdown).toMatch(/^# Introducció$/m);
    expect(r.markdown).toMatch(/^1\. U\n2\. Dos$/m);
    expect(r.markdown).toMatch(/clau\.\[\^1\][\s\S]*\[\^1\]: Text de la nota al peu\.\n$/);
    expect(r.images).toHaveLength(1);
    expect(r.markdown).toContain("![](inkfold-img:1)");
    expect(r.markdown).toMatch(/\*\*negreta\*\*/);
    expect(r.markdown).toMatch(/\*cursiva\*/);
    expect(r.markdown).toMatch(/\[enllaç\]\(https:\/\/inkfold\.cat\/?\)/);
    expect(r.markdown).toMatch(/^- Primer punt$/m);
    expect(r.markdown).toMatch(/\| Mes \| Vendes \|\n\| --- \| --- \|\n\| Gener \| 120 \|/);
    expect(r.markdown).toContain("140 \\| més");
    expect(r.markdown).toContain("col·laboració");
  });
  it("un document exportat per Quire Notes: notes al peu i imatges", async () => {
    const r = await docxToMarkdown(buf("inkfold.docx"));
    // L'índex de Word es torna el bloc d'índex de Quire Notes, i les notes i els enllaços es conserven.
    expect(r.markdown.startsWith("::: toc\n:::\n")).toBe(true);
    expect(r.markdown).toContain("[enllaç](https://softcatala.org) amb nota[^1]");
    expect(r.markdown).not.toContain("](#sec-");
  });
  it("el títol amb un salt de línia i amb color", () => {
    const r = htmlToMarkdown('<h1 class="doc-title"><span class="ink-c-78363e">Avisos de montaje con IA<br />De Almacén a Producción</span></h1><p>Text</p>');
    expect(r.title).toBe("Avisos de montaje con IA De Almacén a Producción");
    expect(r.titleColor).toBe("#78363e");
    expect(htmlToMarkdown('<h1 class="doc-title"><span class="ink-c-78363e">Mig</span> títol</h1>').titleColor).toBeUndefined();
  });

  it("notes al peu de mammoth i títol del document", () => {
    const html = `<h1 class="doc-title">El títol</h1><p>Text<sup><a href="#footnote-1" id="footnote-ref-1">[1]</a></sup> i més[2].</p><ol><li id="footnote-1"><p>La nota. <a href="#footnote-ref-1">↑</a></p></li></ol>`;
    const r = htmlToMarkdown(html);
    expect(r.title).toBe("El títol");
    expect(r.markdown).toBe("Text[^1] i més\\[2\\].\n\n[^1]: La nota.\n");
  });
  it("posa les rutes de les imatges", () => {
    expect(placeImages("![a](inkfold-img:1)\n![b](inkfold-img:2)", ["adjunts/imatge 1.png", ""])).toBe("![a](adjunts/imatge%201.png)\n![b](inkfold-img:2)");
  });
});

describe("Portada de Word", () => {
  it("conserva l'alineació, l'espai buit de la portada i el salt de pàgina", async () => {
    const r = await docxToMarkdown(buf("portada.docx"));
    // Mides: 13 pt i 16 pt sobre una lletra normal d'11 pt (docx fa servir 11 pt per defecte).
    expect(r.markdown).toContain('::: align=center\n<span style="font-size:1.2em">Grau en Enginyeria Informàtica</span>\n:::');
    expect(r.markdown).toContain('<span style="font-size:1.45em">Tryvo: planificació col·laborativa de viatges</span>');
    expect(r.markdown).toContain("::: align=right\nAutor: Albert Mora Costillo\n:::");
    expect(r.markdown).toMatch(/&nbsp;/);
    expect(r.markdown).toMatch(/Curs Acadèmic: 2026-2027\n:::\n\n---pagebreak---\n\n# Introducció/);
    expect(r.markdown).toContain("::: align=justify\nUn text justificat del cos.\n:::");
  });
});

describe("Pàgina de Word", () => {
  it("mida, marges, tipografia, capçalera i peu", async () => {
    const r = await docxToMarkdown(buf("inkfold.docx"));
    expect(r.page).toMatchObject({ size: "A4", orient: "v", m: { t: 25, b: 22, l: 25, r: 25 }, firstNoHeader: true, font: "Literata", hfont: "Instrument Sans" });
    expect(r.page?.footer).toBe("Pàgina {pàgina} de {total}");
    const s = await docxToMarkdown(buf("simple.docx"));
    expect(s.page?.size).toBe("A4");
  });
});
