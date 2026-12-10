// Bloc de codi que, si és de llenguatge «mermaid», dibuixa el diagrama. Al fitxer és un bloc normal:
//   ```mermaid
//   flowchart TD
//     A --> B
//   ```
// Amb el cursor a dins es veu (i s'edita) el text; fora, només el diagrama, que és el que surt al PDF.
import CodeBlock from "@tiptap/extension-code-block";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { DIAGRAM_SAMPLES, renderDiagram } from "../lib/diagram";
import { isChartLang, renderChart } from "../lib/chart";
import { t } from "../i18n";

export const isDiagramLang = (l: unknown) => typeof l === "string" && /^mermaid$/i.test(l.trim());

const editingKey = new PluginKey("diagramEditing");

export const DiagramCodeBlock = CodeBlock.extend({
  addProseMirrorPlugins() {
    return [
      ...(this.parent?.() ?? []),
      // El bloc on hi ha el cursor mostra el text (classe «editing»); la resta, només el diagrama.
      new Plugin({
        key: editingKey,
        props: {
          decorations: (state) => {
            const { $from } = state.selection;
            for (let d = $from.depth; d > 0; d--) {
              const n = $from.node(d);
              if (n.type.name === "codeBlock") {
                const pos = $from.before(d);
                return DecorationSet.create(state.doc, [Decoration.node(pos, pos + n.nodeSize, { class: "editing" })]);
              }
            }
            return null;
          },
        },
      }),
    ];
  },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      let cur = node;
      const dom = document.createElement("div");
      dom.className = "cb-wrap";
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      pre.appendChild(code);
      const bar = document.createElement("div");
      bar.className = "cb-bar";
      bar.contentEditable = "false";
      const view = document.createElement("div");
      view.className = "cb-diagram";
      view.contentEditable = "false";
      dom.append(bar, pre, view);

      const placeCursor = () => {
        const pos = typeof getPos === "function" ? getPos() : null;
        if (pos == null) return;
        editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos + cur.nodeSize - 1)));
        editor.view.focus();
      };
      // Un gràfic s'edita amb el diàleg de dades; un diagrama, amb el text.
      const editChart = () => {
        const pos = typeof getPos === "function" ? getPos() : null;
        if (pos != null) window.dispatchEvent(new CustomEvent("inkfold:chart-edit", { detail: { pos } }));
      };
      view.addEventListener("mousedown", (e) => {
        e.preventDefault();
        if (isChartLang(cur.attrs.language) && !view.classList.contains("err")) editChart();
        else placeCursor();
      });

      const label = document.createElement("span");
      label.textContent = t("Diagrama");
      const pick = document.createElement("select");
      pick.setAttribute("aria-label", t("Exemple de diagrama"));
      pick.innerHTML = `<option value="">${t("Exemples…")}</option>` + DIAGRAM_SAMPLES().map((s) => `<option value="${s.id}">${s.label}</option>`).join("");
      pick.addEventListener("change", () => {
        const s = DIAGRAM_SAMPLES().find((x) => x.id === pick.value);
        pick.value = "";
        const pos = typeof getPos === "function" ? getPos() : null;
        if (!s || pos == null) return;
        if (cur.textContent.trim() && !confirm(t("Vols substituir el diagrama per l'exemple?"))) return;
        const n = editor.schema.nodes.codeBlock.create({ language: "mermaid" }, editor.schema.text(s.code));
        editor.view.dispatch(editor.state.tr.replaceWith(pos, pos + cur.nodeSize, n));
      });
      const help = document.createElement("a");
      help.textContent = t("Com s'escriu?");
      help.href = "https://mermaid.js.org/intro/syntax-reference.html";
      help.target = "_blank";
      help.rel = "noopener";
      const cLabel = document.createElement("span");
      cLabel.textContent = t("Gràfic");
      const cEdit = document.createElement("button");
      cEdit.type = "button";
      cEdit.className = "cb-btn";
      cEdit.textContent = t("Edita les dades…");
      cEdit.addEventListener("mousedown", (e) => e.preventDefault());
      cEdit.addEventListener("click", editChart);
      const mm = [label, pick, help];
      const ch = [cLabel, cEdit];
      bar.append(...mm, ...ch);

      let timer: number | undefined;
      let seq = 0;
      const draw = () => {
        const chart = isChartLang(cur.attrs.language);
        const diagram = chart || isDiagramLang(cur.attrs.language);
        dom.classList.toggle("is-diagram", diagram);
        dom.classList.toggle("is-chart", chart);
        for (const el of mm) el.hidden = chart;
        for (const el of ch) el.hidden = !chart;
        if (!diagram) {
          view.replaceChildren();
          return;
        }
        clearTimeout(timer);
        if (chart) {
          ++seq;
          const r = renderChart(cur.textContent);
          if ("svg" in r) {
            view.innerHTML = r.svg;
            view.classList.remove("err");
            view.title = t("Clica per editar les dades");
          } else {
            view.textContent = t("El gràfic té un error: {e}", { e: r.error });
            view.classList.add("err");
            view.title = "";
          }
          window.dispatchEvent(new Event("inkfold:media-loaded"));
          return;
        }
        view.title = "";
        const mine = ++seq;
        timer = window.setTimeout(async () => {
          const r = await renderDiagram(cur.textContent);
          if (mine !== seq) return;
          if ("svg" in r) {
            view.innerHTML = r.svg;
            view.classList.remove("err");
          } else {
            view.textContent = t("El diagrama té un error: {e}", { e: r.error });
            view.classList.add("err");
          }
          window.dispatchEvent(new Event("inkfold:media-loaded"));
        }, 250);
      };
      draw();

      return {
        dom,
        contentDOM: code,
        update: (n) => {
          if (n.type !== cur.type) return false;
          const changed = n.textContent !== cur.textContent || n.attrs.language !== cur.attrs.language;
          cur = n;
          if (changed) draw();
          return true;
        },
        ignoreMutation: (m) => !code.contains(m.target as globalThis.Node) && m.type !== "selection",
        destroy: () => clearTimeout(timer),
      };
    };
  },
});
