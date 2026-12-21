// Estils del full. Els comparteixen la vista de pàgina, la impressió a PDF i l'HTML exportat,
// perquè els tres facin servir exactament les mateixes mides.
// Regla clau: els blocs de primer nivell no tenen marges (que es fusionarien), només
// espai intern; així l'alçada de cada bloc no depèn d'on cau i la paginació és exacta.
export const PAGE_CSS = `
.pg { position: relative; flex: none; background: #FFFEFB; color: var(--pcolor); overflow: hidden; color-scheme: light; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.pg-head, .pg-foot { position: absolute; font-family: var(--f-ui); font-size: 11px; line-height: 1.3; color: #6F6457; display: flex; gap: 12px; white-space: nowrap; overflow: hidden; user-select: none; }
.pg-foot { justify-content: center; }
.pg-body { position: absolute; z-index: 1; }
.pflow { font-family: var(--pfont); font-size: var(--psize); line-height: var(--plh); color: var(--pcolor); }
.pflow .pm > * { margin: 0 !important; padding-bottom: .7em; display: flow-root; }
.pflow .pm > p:empty, .pflow .pm > p:has(> br.ProseMirror-trailingBreak:only-child) { min-height: calc(1em * var(--plh)); }
.pflow .ptitle-box { padding-bottom: .9em; }
.pflow .ptitle, .pflow textarea.ptitle { display: block; width: 100%; margin: 0; padding: 0; border: 0; background: none; outline: none; resize: none; overflow: hidden; font-family: var(--phfont); font-size: 2.1em; line-height: 1.18; font-weight: 600; letter-spacing: -.01em; color: var(--ptcolor, var(--phcolor)); text-wrap: balance; }
.pflow textarea.ptitle::placeholder { color: #B3A794; }
.pflow .pm > h1, .pflow .pm > h2, .pflow .pm > h3 { font-family: var(--phfont); color: var(--phcolor); font-weight: 600; text-wrap: balance; }
.pflow .pm > h1 { font-size: 1.75em; line-height: 1.2; padding-top: .6em; padding-bottom: .35em; }
.pflow .pm > h2 { font-size: 1.42em; line-height: 1.25; padding-top: .85em; padding-bottom: .3em; }
.pflow .pm > h3 { font-size: 1.14em; line-height: 1.3; padding-top: .65em; padding-bottom: .25em; }
.pflow ul, .pflow ol { padding-left: 1.3em; }
.pflow li { margin: .15em 0; }
.pflow li p { margin: 0; }
.pflow li::marker { color: #6F6457; }
.pflow .pm > blockquote { padding-left: 1em; font-style: italic; color: #5E554A; background: linear-gradient(#D2C6B3, #D2C6B3) left top / 3px calc(100% - .7em) no-repeat; }
.pflow blockquote p { margin: 0; }
.pflow .pm > pre, .pflow .pm > .cb-wrap > pre { font-family: var(--f-mono); font-size: .82em; line-height: 1.55; white-space: pre-wrap; padding: 8px 10px; background: #F5F0E7; background-clip: padding-box; border-bottom: .85em solid transparent; border-radius: 6px; }
.pflow pre code { background: none; padding: 0; font-size: inherit; }
.pflow .cb-bar { display: none; }
.pflow .cb-wrap.is-diagram:not(.editing) > pre { display: none; }
.pflow .cb-wrap .cb-diagram { display: none; }
.pflow .cb-wrap.is-diagram .cb-diagram { display: flex; justify-content: center; padding-bottom: .85em; }
.pflow .cb-wrap.is-diagram .cb-diagram svg { max-width: 100%; max-height: calc(var(--pcontenth, 900px) - 2em); height: auto; }
.pflow code { font-family: var(--f-mono); font-size: .85em; background: #F5F0E7; border-radius: 3px; padding: 0 3px; }
.pflow .pm > hr { border: 0; height: auto; padding: .7em 0; background: linear-gradient(#D2C6B3, #D2C6B3) center / 40% 1px no-repeat; }
.pflow strong { font-weight: 600; }
.pflow a, .pflow .wikilink { color: var(--phcolor); text-decoration: underline; text-decoration-color: #D2C6B3; text-underline-offset: 3px; }
.pflow .wikilink::before, .pflow .wikilink::after { content: none; }
.pflow .pg-split { display: block; user-select: none; }
.pflow table { width: 100% !important; border-collapse: collapse; table-layout: fixed; font-size: .86em; line-height: 1.4; font-variant-numeric: tabular-nums; }
.pflow th, .pflow td { --cell-pt: 5px; padding: var(--cell-pt) 8px 5px; vertical-align: top; text-align: left; border-bottom: 1px solid #DCD2C1; border-right: 1px solid #ECE5D8; overflow-wrap: anywhere; }
.pflow th:last-child, .pflow td:last-child { border-right: 0; }
.pflow th { font-family: var(--f-ui); font-weight: 600; font-size: .92em; background: var(--pthbg, #F4EFE6); border-bottom: 1.5px solid #D2C6B3; color: var(--pthfg, #2C2721); }
.pflow th p, .pflow td p { margin: 0; }
.pflow .pg-rowcut { padding-top: calc(var(--cell-pt) + var(--cut, 0px)) !important; border-right-color: transparent; background: linear-gradient(#ECE5D8, #ECE5D8) right bottom / 1px calc(100% - var(--cut, 0px)) no-repeat; }
.pflow .pg-rowcut:last-child { background: none; }
.pflow .selectedCell { background: rgba(71,112,95,.14); }
.ghost-head { position: absolute; z-index: 1; pointer-events: none; user-select: none; }
.pflow .pm > .cut { padding-bottom: 0; }
/* L'últim element d'un tros partit acaba just on el va tallar la paginació (sense el marge de sota). */
.pflow .pm > .cut li:last-child { margin-bottom: 0; }
.pflow .pm > .pbreak, .pflow .pm > .freechip { height: 0; padding: 0; overflow: hidden; visibility: hidden; }
.pg .free-print, .freebox textarea { font-family: var(--pfont); font-size: var(--psize); line-height: var(--plh); color: var(--pcolor); white-space: pre-wrap; overflow-wrap: anywhere; }
.pg .free-print { position: absolute; z-index: 2; }
.pg .free-print.back { z-index: 0; }
.pg .free-print img { display: block; width: 100%; height: auto; }
.pg .free-print.shape svg { position: absolute; inset: 0; }
.pg .free-shape-text { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 6%; text-align: center; font-family: var(--phfont, var(--pfont)); line-height: 1.15; }
/* Imatges i signatures: també a la vista Flux (aquests estils són globals). La mida és un % de l'amplada del text. */
figure.qimg, figure.qsig { margin: 0; display: flex !important; flex-direction: column; align-items: center; }
figure.qimg.al-left, figure.qsig.al-left { align-items: flex-start; }
figure.qimg.al-right, figure.qsig.al-right { align-items: flex-end; }
figure.qimg img { display: block; width: var(--w, auto); max-width: 100%; height: auto; }
.pflow figure.qimg img { max-height: calc(var(--pcontenth, 1000px) - 2.5em); object-fit: contain; }
figure.qimg.missing img { display: none; }
/* Text al voltant: la imatge flota a un costat i el text l'envolta. La mida és un % de l'amplada del text. */
figure.qimg.wrap { width: var(--w, 40%); box-sizing: border-box; }
figure.qimg.wrap img { width: 100%; }
figure.qimg.wrap.al-left { float: left; padding: .2em 1.1em .5em 0 !important; }
figure.qimg.wrap.al-right { float: right; padding: .2em 0 .5em 1.1em !important; }
.pflow .pm > p { display: block; }
figure.qimg.missing::after { content: attr(data-msg); display: block; width: 100%; box-sizing: border-box; padding: 18px 14px; border: 1.5px dashed #CDBFA8; border-radius: 6px; color: #8A3B2B; font: 13px/1.4 var(--f-ui); text-align: center; }
figure.qsig img, figure.qsig figcaption { width: var(--w, 40%); box-sizing: border-box; }
figure.qsig img { display: block; height: auto; max-height: 30mm; object-fit: contain; object-position: left bottom; }
figure.qsig.al-center img { object-position: center bottom; }
figure.qsig.al-right img { object-position: right bottom; }
figure.qsig figcaption { border-top: 1px solid color-mix(in srgb, currentColor 45%, transparent); padding-top: 4px; font-size: .82em; line-height: 1.35; display: flex; flex-direction: column; }
figure.qsig figcaption b { font-weight: 600; }
figure.qsig.missing img { min-height: 18mm; }
/* Notes al peu. La crida porta el número com a atribut (el calcula l'editor) perquè sigui igual a tot arreu. */
sup.fnref { font-size: .68em; line-height: 0; vertical-align: super; font-variant-numeric: lining-nums; padding: 0 .08em; cursor: pointer; }
sup.fnref::after { content: attr(data-n); }
.pflow sup.fnref { color: var(--phcolor); }
.pg-notes { position: absolute; z-index: 1; font-family: var(--pfont); font-size: calc(var(--psize) * .8); line-height: 1.38; color: var(--pcolor); }
.pg-notes::before { content: ""; display: block; width: 30%; border-top: 1px solid #C9BCA7; margin-bottom: .4em; }
.pg-note { display: flex; gap: .5em; padding-top: .12em; }
.pg-note b { font-weight: 400; min-width: 1em; font-variant-numeric: tabular-nums; }
.pg-note span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
/* Índex automàtic. Global (Flux i Pàgina). Els números de pàgina van en una columna fixa perquè no canviïn l'alçada. */
nav.qtoc { display: block; margin: .4em 0 1.2em; user-select: none; }
.qtoc-title { font-family: var(--phfont, inherit); color: var(--phcolor, inherit); font-weight: 600; font-size: 1.25em; line-height: 1.3; margin-bottom: .5em; }
nav.qtoc ol.qtoc-list { list-style: none; margin: 0; padding: 0; }
nav.qtoc .qtoc-e { margin: 0; padding: 0; line-height: 1.5; }
nav.qtoc .qtoc-e.l1 { font-weight: 600; margin-top: .35em; }
nav.qtoc .qtoc-e.l2 { padding-left: 1.2em; }
nav.qtoc .qtoc-e.l3 { padding-left: 2.4em; font-size: .94em; }
.qtoc-a { display: flex; align-items: baseline; gap: .35em; color: inherit !important; text-decoration: none !important; cursor: pointer; border-radius: 3px; }
.qtoc-a:hover .qtoc-t { text-decoration: underline; text-decoration-color: currentColor; text-underline-offset: 3px; }
.qtoc-a:focus-visible { outline: 2px solid var(--phcolor, currentColor); outline-offset: 2px; }
.qtoc-t { min-width: 0; overflow-wrap: anywhere; }
.qtoc-dots { flex: 1; min-width: 1.5em; border-bottom: 1px dotted color-mix(in srgb, currentColor 45%, transparent); transform: translateY(-.28em); }
.qtoc-p { flex: none; min-width: 2.2em; text-align: right; font-variant-numeric: tabular-nums lining-nums; }
nav.qtoc:not(.paged) .qtoc-dots, nav.qtoc:not(.paged) .qtoc-p { visibility: hidden; }
.qtoc-empty { margin: 0; font-style: italic; opacity: .7; }
.ProseMirror-focused nav.qtoc.ProseMirror-selectednode { outline: 2px solid var(--phcolor, #47705f); outline-offset: 6px; border-radius: 4px; }
.pflow-root.hnum .qtoc-t[data-num]::before { content: attr(data-num) " "; opacity: .6; }
/* Bibliografia: sagnat francès (APA) o número a l'esquerra (numèric). */
section.qbib { display: block; margin: .4em 0 1.2em; user-select: none; }
.qbib-title { font-family: var(--phfont, inherit); color: var(--phcolor, inherit); font-weight: 600; font-size: 1.25em; line-height: 1.3; margin-bottom: .5em; }
section.qbib ol.qbib-list { list-style: none; margin: 0; padding: 0; }
section.qbib .qbib-e { margin: 0 0 .45em; padding: 0; }
.qbib-in { padding-left: 2em; text-indent: -2em; overflow-wrap: anywhere; }
section.qbib.num .qbib-in { padding-left: 2.6em; text-indent: -2.6em; }
.qbib-n { display: inline-block; min-width: 2.6em; text-indent: 0; font-variant-numeric: tabular-nums lining-nums; }
.qbib-empty { margin: 0; font-style: italic; opacity: .7; }
.ProseMirror-focused section.qbib.ProseMirror-selectednode { outline: 2px solid var(--phcolor, #47705f); outline-offset: 6px; border-radius: 4px; }
/* Cita al text: el text el posa l'editor (data-label) segons les fonts i l'estil del document. */
span.cite { cursor: pointer; white-space: nowrap; }
span.cite::after { content: attr(data-label); }
span.cite.missing { color: #8A3B2B; text-decoration: underline wavy color-mix(in srgb, #8A3B2B 50%, transparent); text-underline-offset: 3px; }
span.cite.ProseMirror-selectednode { background: rgba(71,112,95,.16); border-radius: 3px; }
/* Columnes: global (Flux i Pàgina). Dins de cada columna, els blocs porten l'espai de sota com els de fora. */
div.qcols { display: grid !important; grid-template-columns: repeat(var(--n, 2), minmax(0, 1fr)); column-gap: 1.6em; }
div.qcol { min-width: 0; }
div.qcol > * { margin-top: 0 !important; margin-bottom: 0 !important; padding-bottom: .7em; }
div.qcol > :last-child { padding-bottom: 0; }
.pflow div.qcol > h1, .pflow div.qcol > h2, .pflow div.qcol > h3 { font-family: var(--phfont); color: var(--phcolor); font-weight: 600; }
.pflow-root.hnum { counter-reset: h2; }
.pflow-root.hnum .pm > h2 { counter-increment: h2; counter-reset: h3; }
.pflow-root.hnum .pm > h2::before { content: counter(h2) ". "; opacity: .6; }
.pflow-root.hnum .pm > h3 { counter-increment: h3; }
.pflow-root.hnum .pm > h3::before { content: counter(h2) "." counter(h3) "  "; opacity: .6; }
.pflow-root.draft .pg::after { content: "ESBORRANY"; position: absolute; inset: 0; display: grid; place-items: center; font: 600 84px var(--f-ui); letter-spacing: .1em; color: rgba(176,108,98,.13); transform: rotate(-32deg); pointer-events: none; }
.pflow ul[data-type="taskList"] { list-style: none; padding-left: 0.2em; }
.pflow ul[data-type="taskList"] li { display: flex; align-items: flex-start; gap: 0.5em; }
.pflow ul[data-type="taskList"] li > label { flex: none; margin-top: 0.28em; }
.pflow ul[data-type="taskList"] li > div { flex: 1; min-width: 0; }
.pflow ul[data-type="taskList"] li[data-checked="true"] > div { opacity: .6; text-decoration: line-through; }
.pflow p.qcap { text-align: center; font-size: .9em; font-style: italic; }
.pflow .qcap-n { font-weight: 600; }
.pflow .qmath-block { position: relative; display: flex; justify-content: center; align-items: center; padding: .2em 3.2em .85em; }
.pflow .qmath-block .katex-display { margin: 0; }
.pflow .qmath-num { position: absolute; right: 0; top: 50%; transform: translateY(calc(-50% - .3em)); }
.pflow .qmath .katex { font-size: 1.05em; }
/* El full és sempre blanc: el ressalt no pot dependre del tema (en fosc, --accent-soft és gairebé negre). */
.pflow .qmath:hover, .pflow .qmath.ProseMirror-selectednode, .pflow .qmath-block:hover, .pflow .qmath-block.ProseMirror-selectednode { background: rgba(71,112,95,.12); }
.pflow-root .qxref { color: inherit; border: 0; }
/* Al PDF i a l'HTML, el text ja amb els canvis acceptats (com els comentaris, les marques no hi surten). */
.pflow-root del.rev-del { display: none; }
.pflow-root ins.rev-ins { text-decoration: none; color: inherit; background: none; }
`;

/** Estils només per a la impressió des de l'app: s'amaga tota la interfície i queden els fulls. */
export const PRINT_APP_CSS = `
@media screen { body > .print-root { display: none !important; } }
@media print {
  html, body { height: auto !important; overflow: visible !important; background: #fff !important; }
  body > *:not(.print-root) { display: none !important; }
  body > .print-root { display: block !important; }
  body > .print-root .pg { break-after: page; page-break-after: always; box-shadow: none; }
  body > .print-root .pg:last-child { break-after: auto; page-break-after: auto; }
}
`;

let injected = false;
export function injectPageCss() {
  if (injected) return;
  injected = true;
  const s = document.createElement("style");
  s.dataset.inkfold = "page";
  s.textContent = PAGE_CSS + PRINT_APP_CSS;
  document.head.appendChild(s);
}
