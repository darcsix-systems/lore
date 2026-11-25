/**
 * Styles of a register map, which is HTML tables around register diagrams. They use only the page's own colours (`currentColor`
 * and mixes of it), so the same rules serve the viewer in any theme and the PDF, where themes never apply.
 */
export const REGMAP_CSS = `
.regmap { margin: 0 0 1.2em; }
.regmap-title { font-weight: 650; margin: 0 0 .4em; }
.regmap table { display: table; width: 100%; font-size: 0.92em; }
.regmap td.regmap-num, .regmap td.regmap-name { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.95em; white-space: nowrap; }
.regmap td.regmap-reserved { opacity: .6; font-style: italic; }
.regmap-reg { margin: 1.6em 0 0; break-inside: avoid; }
.regmap-reg-title { font-weight: 650; margin: 0 0 .3em; }
.regmap-reg-addr { font-weight: 400; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; opacity: .7; font-size: .9em; }
.regmap-desc { margin: 0 0 .4em; opacity: .85; }
.regmap-failed pre { margin-top: 4px; }
`;
