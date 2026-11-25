import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { convertWaveDrom } from '../src/shared/timing/wavedrom.ts';
import { parseTiming } from '../src/shared/timing/spec.ts';

describe('importing WaveDrom', () => {
  it('converts the tutorial diagram: clock, levels, a bus with data, and a break', () => {
    const { yaml, warnings } = convertWaveDrom(`{ signal: [
      { name: "clk",  wave: "p...." },
      { name: "Data", wave: "x.345x", data: "head body tail" },
      { name: "Request", wave: "01..0." },
      { name: "Ack", wave: "0..|10" },
    ]}`);
    expect(warnings).toEqual(['Coloured bus values (2 to 9) are drawn as one bus colour.']);
    const t = parseTiming(yaml);
    expect(t.signals.map(s => s.name)).toEqual(['clk', 'Data', 'Request', 'Ack']);
    expect(t.signals[0]!.ticks.map(x => x.level)).toEqual(Array(6).fill('p'));
    expect(t.signals[1]!.ticks.filter(x => x.fresh).map(x => x.label)).toEqual(['', 'head', 'body', 'tail', '']);
    expect(t.signals[1]!.ticks.filter(x => x.level === 'bus' && x.fresh).length).toBe(3);
    expect(t.signals[3]!.ticks.some(x => x.gap)).toBe(true);
  });
  it('accepts WaveDrom\'s looser JavaScript notation, including single quotes and trailing commas', () => {
    const { yaml } = convertWaveDrom("{signal: [{name: 'a', wave: '01',}, ],}");
    expect(parseTiming(yaml).signals[0]!.name).toBe('a');
  });
  it('maps groups, the heading and foot, tick numbers and the other level characters', () => {
    const { yaml, warnings } = convertWaveDrom(`{ signal: [
      ["Bus", { name: "a", wave: "hlHL" }, { name: "b", wave: "PNud" }],
      {},
      { name: "c", wave: "0z1x" },
    ], head: { text: "Title", tick: 0 }, foot: { text: ["tspan", "Foot"] } }`);
    const t = parseTiming(yaml);
    expect(t.title).toBe('Title');
    expect(t.footer).toBe('Foot');
    expect(t.numbers).toBe(true);
    expect(t.groups).toEqual([{ name: 'Bus', first: 0, last: 1 }]);
    expect(t.signals[0]!.ticks.map(x => x.level)).toEqual(['1', '0', '1', '0']);
    expect(t.signals[1]!.ticks.map(x => x.level)).toEqual(['p', 'n', '1', '0']);
    expect(warnings).toEqual(expect.arrayContaining([expect.stringContaining('Pull-up'), expect.stringContaining('Blank spacer')]));
  });
  it('turns node letters and edges into arrows', () => {
    const { yaml, warnings } = convertWaveDrom(`{ signal: [
      { name: "A", wave: "01.0", node: ".a..b" },
      { name: "B", wave: "0.10", node: "..c." },
    ], edge: ["a~>c wait", "a-b", "b<->c span", "a-|c"] }`);
    const t = parseTiming(yaml);
    expect(t.arrows.map(a => [a.from.signal, a.from.tick, a.to.signal, a.to.tick, a.kind, a.text])).toEqual([
      [0, 1, 1, 2, '~>', 'wait'], [0, 1, 0, 4, '-', ''], [0, 4, 1, 2, '<->', 'span'], [0, 1, 1, 2, '-', ''],
    ]);
    expect(warnings).toEqual([expect.stringContaining('bar')]);
  });
  // Found by running the importer over WaveDrom's own test files.
  it('gives signals that share a name an id, so an arrow can say which', () => {
    const { yaml, warnings } = convertWaveDrom(`{ signal: [ { name: 'a', wave: '01', node: '.x' }, { name: 'a', wave: '10', node: 'y.' } ], edge: ['y->x'] }`);
    const t = parseTiming(yaml);
    expect(t.arrows).toHaveLength(1);
    expect(warnings).toEqual([]);
  });
  it('anchors the markers of a line that has only node letters to the signal above it', () => {
    const { yaml, warnings } = convertWaveDrom(`{ signal: [ { name: 'A', wave: '0..1', node: '...a' }, { node: '.b..' } ], edge: ['a-b'] }`);
    expect(parseTiming(yaml).arrows).toHaveLength(1);
    expect(warnings.join(' ')).toMatch(/only node markers/);
  });
  it('reads the + edge as a measure, and says so', () => {
    const { yaml, warnings } = convertWaveDrom(`{ signal: [ { name: 'A', wave: '01.0', node: '.a.b' } ], edge: ['a+b 5 ms'] }`);
    expect(parseTiming(yaml).arrows[0]).toMatchObject({ kind: '<->' });
    expect(warnings.join(' ')).toMatch(/\+/);
  });
  it('carries a phase as a delay, saying what is lost', () => {
    const { yaml, warnings } = convertWaveDrom('{ signal: [{ name: "a", wave: "0101", phase: 0.5 }, { name: "b", wave: "0101", phase: 1 }] }');
    const t = parseTiming(yaml);
    expect(t.signals[0]!.phase).toBe(0.5);
    expect(t.signals[0]!.ticks).toHaveLength(3);
    expect(t.signals[1]!.phase).toBe(0);
    expect(warnings).toEqual([expect.stringContaining('phase of 0.5')]);
  });
  it('turns hscale into a wider tick, names an unnamed signal, and keeps a label with brackets', () => {
    const { yaml, warnings } = convertWaveDrom('{ signal: [{ wave: "=", data: ["D[3:0]"] }, { name: "b", wave: "=", data: ["a]b"] }], config: { hscale: 2 } }');
    const t = parseTiming(yaml);
    expect(t.style.tickWidth).toBe(88);
    expect(t.signals[0]!.name).toBe('·');
    expect(t.signals[0]!.ticks[0]!.label).toBe('D[3:0]');
    expect(t.signals[1]!.ticks[0]!.label).toBe('a)b');
    expect(warnings).toEqual(expect.arrayContaining([expect.stringContaining('no name')]));
  });
  it('says what it will not do, in words', () => {
    expect(() => convertWaveDrom('{ reg: [] }')).toThrow(/register diagram/);
    expect(() => convertWaveDrom('{ assign: [] }')).toThrow(/logic diagram/);
    expect(() => convertWaveDrom('[1, 2]')).toThrow(/object/);
    expect(() => convertWaveDrom('{ nope: 1 }')).toThrow(/"signal" list/);
    expect(() => convertWaveDrom('{ signal: [ { name: "x" } ] }')).toThrow(/no signals/);
    expect(() => convertWaveDrom('{ signal: [ ')).toThrow(/not WaveDrom JSON/);
    expect(convertWaveDrom('{ signal: [{ name: "a", wave: "0" }], zzz: 1 }').warnings).toEqual(['"zzz" is not carried across.']);
  });
  it('never lets a document smuggle markup or YAML through a name or label', () => {
    const { yaml } = convertWaveDrom(JSON.stringify({ signal: [{ name: 'a: b\n- c # x', wave: '=', data: ['"}\n- name: evil'] }] }));
    const t = parseTiming(yaml);
    expect(t.signals).toHaveLength(1);
    expect(t.signals[0]!.name).toBe('a: b\n- c # x');
  });
});

describe('lore import-wavedrom', () => {
  const run = (args: string[], input?: string) => spawnSync('node', ['bin/lore.mjs', 'import-wavedrom', ...args], { input, encoding: 'utf8' });
  const built = (() => { try { execFileSync('test', ['-f', 'dist/server/importCli.mjs']); return true; } catch { return false; } })();
  it.skipIf(!built)('prints a block on standard output and the warnings on standard error', () => {
    const r = run(['-'], '{ signal: [{ name: "a", wave: "x.3", data: ["v"] }] }');
    expect(r.status).toBe(0);
    expect(r.stdout.startsWith('```timing\n')).toBe(true);
    expect(r.stdout.trimEnd().endsWith('```')).toBe(true);
    expect(r.stderr).toContain('warning: Coloured bus values');
    expect(run(['-', '--as', 'asciidoc'], '{ signal: [{ name: "a", wave: "01" }] }').stdout.startsWith('[source,timing]\n----\n')).toBe(true);
    expect(run(['-', '--as', 'yaml'], '{ signal: [{ name: "a", wave: "01" }] }').stdout.startsWith('signals:')).toBe(true);
  });
  it.skipIf(!built)('exits with 2 for a request that cannot be met, and 1 for a diagram it cannot read', () => {
    expect(run([]).status).toBe(2);
    expect(run(['nope.json']).status).toBe(2);
    expect(run(['-', '--as', 'pdf'], '{}').status).toBe(2);
    expect(run(['-'], '{ reg: [] }').status).toBe(1);
  });
});
