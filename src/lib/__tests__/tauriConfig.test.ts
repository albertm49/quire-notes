import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const conf = JSON.parse(readFileSync(new URL("../../../src-tauri/tauri.conf.json", import.meta.url), "utf8"));

describe("Configuració de Tauri", () => {
  // `freezePrototype` congela Object.prototype: mammoth (underscore), Mermaid, d3 i cytoscape fan
  // `X.prototype.toString = …` en carregar-se i, en mode estricte, peten. A l'app instal·lada no es
  // podia convertir cap Word ni dibuixar cap diagrama.
  it("no congela Object.prototype", () => {
    expect(conf.app.security.freezePrototype).not.toBe(true);
  });
  it("manté la CSP estricta", () => {
    expect(conf.app.security.csp["script-src"]).toBe("'self'");
    expect(conf.app.security.csp["object-src"]).toBe("'none'");
  });
});
