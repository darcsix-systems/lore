// Writes the sample documents used by the spike.
import { writeFileSync } from 'node:fs';
const d = new URL('./samples/', import.meta.url).pathname;
const para = i => `Section ${i} describes how the service behaves under load, including the retry budget, the back-pressure signal and the ordering guarantees offered to clients. Operators should read it alongside the [capacity notes](#section-1-overview), because the limits interact in ways that are easy to miss when each is considered alone.`;
const adocPara = i => para(i).replace('[capacity notes](#section-1-overview)', '<<_section_1_overview,capacity notes>>');
let md = '---\ntitle: Platform Architecture Reference\n---\n\n# Platform Architecture Reference\n\n';
let adoc = '= Platform Architecture Reference\n:stem: latexmath\n\n';
const names = ['Overview','Data Flow','Consistency Model','Capacity Limits','Failure Handling','Observability','Deployment','Security Boundaries'];
names.forEach((n, k) => {
  const i = k + 1;
  md += `## Section ${i}: ${n}\n\n${para(i)}\n\n### Behaviour\n\n${para(i)}\n\nThe latency budget follows $L_{p99} = \\sum_{k=1}^{n} \\frac{w_k}{\\mu_k - \\lambda_k}$ for each stage.\n\n$$\nA(t) = \\int_{0}^{t} \\rho(s)\\,e^{-\\gamma (t-s)}\\,ds \\quad\\text{where}\\quad \\gamma > 0\n$$\n\n`;
  adoc += `== Section ${i}: ${n}\n\n${adocPara(i)}\n\n=== Behaviour\n\n${adocPara(i)}\n\nThe latency budget follows stem:[L_{p99} = \\sum_{k=1}^{n} \\frac{w_k}{\\mu_k - \\lambda_k}] for each stage.\n\n[stem]\n++++\nA(t) = \\int_{0}^{t} \\rho(s)\\,e^{-\\gamma (t-s)}\\,ds \\quad\\text{where}\\quad \\gamma > 0\n++++\n\n`;
  const mer = `flowchart LR\n  C[Client ${i}] --> G{Gateway}\n  G -->|read| R[(Replica)]\n  G -->|write| P[(Primary)]\n  P --> R`;
  md += '```mermaid\n' + mer + '\n```\n\n';
  adoc += `[source,mermaid]\n----\n${mer}\n----\n\n`;
  md += `| Limit | Default | Notes |\n|---|---|---|\n| Connections | ${i * 500} | Per node |\n| Queue depth | ${i * 128} | Applies before shedding |\n| Retry budget | ${i * 2}% | Of successful requests |\n\n`;
  adoc += `[cols="1,1,2",options="header"]\n|===\n|Limit |Default |Notes\n|Connections |${i * 500} |Per node\n|Queue depth |${i * 128} |Applies before shedding\n|Retry budget |${i * 2}% |Of successful requests\n|===\n\n`;
  const code = `export function shed(depth: number): boolean {\n  // Section ${i}: reject once the queue passes its limit.\n  return depth > ${i * 128};\n}`;
  md += '```ts\n' + code + '\n```\n\n';
  adoc += `[source,ts]\n----\n${code}\n----\n\n`;
});
writeFileSync(d + 'sample.md', md);
writeFileSync(d + 'sample.adoc', adoc);
writeFileSync(d + 'sample.html', `<!doctype html><html><head><meta charset="utf-8"><title>Standalone Release Notes</title>
<style>body{font-family:Georgia,serif;margin:0;color:#223}h1{color:#7a1f5c;border-bottom:3px solid #7a1f5c}.box{background:#fbeef7;padding:12px;margin:12px 0}</style>
<script>document.write('<p id="js-ran">SCRIPT RAN</p>')</script></head><body><h1>Standalone Release Notes</h1>
${names.map(n => `<div class="box"><h2>${n}</h2><p>${para(1).replace(/\[|\]\(.*?\)/g, '')}</p></div>`).join('\n')}
<img src="https://example.com/tracker.png" alt="remote image"></body></html>`);
