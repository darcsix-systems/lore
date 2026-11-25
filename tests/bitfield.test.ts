import { describe, expect, it } from 'vitest';
import { spawnSync, execFileSync } from 'node:child_process';
import { convertBitfield } from '../src/shared/register/bitfield.ts';
import { convertWaveDrom } from '../src/shared/timing/wavedrom.ts';
import { parseRegister } from '../src/shared/register/spec.ts';

describe('importing a WaveDrom register diagram', () => {
  it('converts the list of fields the bitfield tool takes', () => {
    const { yaml, warnings } = convertBitfield(JSON.stringify([
      { name: 'IPO', bits: 8, attr: 'RO' },
      { bits: 7 },
      { name: 'BRK', bits: 5, attr: 'RW', type: 4 },
      { name: 'CPK', bits: 1 },
      { name: 'Clear', bits: 3 },
      { bits: 8 },
    ]));
    expect(warnings).toEqual([]);
    const r = parseRegister(yaml);
    expect(r.bits).toBe(32);
    expect(r.fields.map(f => [f.name, f.lo, f.width, f.reserved])).toEqual([
      ['IPO', 0, 8, false], ['', 8, 7, true], ['BRK', 15, 5, false], ['CPK', 20, 1, false], ['Clear', 21, 3, false], ['', 24, 8, true],
    ]);
    expect(r.fields[0]!.attr).toEqual(['RO']);
    expect(r.fields[2]!.paint).toEqual({ palette: 2 });                 // type 4 is the third palette colour
  });
  it('reads the WaveJSON object, with its config, and WaveDrom\'s looser notation', () => {
    const { yaml, warnings } = convertBitfield("{reg: [{name: 'A', bits: 8}, {name: 'B', bits: 8, attr: ['RW', 3]}], config: {lanes: 2, hflip: true, fontsize: 14, fontweight: 'bold', hspace: 480, bits: 16}}");
    expect(warnings).toEqual([]);
    const r = parseRegister(yaml);
    expect(r).toMatchObject({ bits: 16, lanes: 2, direction: 'lsb-left' });
    expect(r.style).toMatchObject({ fontSize: 12, fontWeight: 700, bitWidth: 60 });
    expect(r.fields[1]).toMatchObject({ attr: ['RW'], value: '00000011' });
  });
  it('turns a number in attr into the value of the field, and says what else it could not carry across', () => {
    const { yaml, warnings } = convertBitfield(JSON.stringify({ reg: [{ name: 'X', bits: 4, attr: [1, 2], type: 'ctl', rotate: 0, fontsize: 9 }, { name: 'bad', bits: 0 }], config: { label: {} }, extra: 1 }));
    expect(parseRegister(yaml).fields[0]).toMatchObject({ value: '0001', type: 'ctl', rotate: 'never' });
    expect(warnings).toEqual(expect.arrayContaining([
      expect.stringContaining('Only the first number'), expect.stringContaining('"fontsize"'), expect.stringContaining('"bad"'),
      expect.stringContaining('config.label'), expect.stringContaining('"extra"'),
    ]));
  });
  it('carries vflip, vspace and compact across', () => {
    const { yaml, warnings } = convertBitfield(JSON.stringify({ reg: [{ name: 'X', bits: 16 }], config: { vflip: true, vspace: 160, compact: true, lanes: 2 } }));
    const r = parseRegister(yaml);
    expect(r.laneOrder).toBe('lsb-top');
    expect(r.style).toMatchObject({ rowHeight: 92, rowFixed: true, laneGap: 8 });
    expect(warnings).toEqual([]);
  });
  it('keeps a long list of attr lines, as a real RISC-V diagram has', () => {
    const { yaml } = convertBitfield(JSON.stringify([{ bits: 3, name: 'funct3', attr: ['ADD', 'SLT', 'SLTU', 'AND', 'OR', 'XOR', 'SLL', 'SRL', 'SUB', 'SRA'] }]));
    expect(parseRegister(yaml).fields[0]!.attr).toHaveLength(10);
  });
  it('says what it will not do, in words', () => {
    expect(() => convertBitfield('{ signal: [] }')).toThrow(/lore import-wavedrom/);
    expect(() => convertBitfield('{ nope: 1 }')).toThrow(/list of fields/);
    expect(() => convertBitfield('{ reg: 3 }')).toThrow(/must be a list/);
    expect(() => convertBitfield('[{ "name": "x" }]')).toThrow(/no fields/);
    expect(() => convertBitfield('[ ')).toThrow(/not WaveDrom register JSON/);
    expect(convertBitfield('{ reg: [{ name: A, bits: 4 }], config: { bits: 2 } }').warnings).toEqual([expect.stringContaining('config.bits (2)')]);
  });
  it('never lets a name or note smuggle YAML through', () => {
    const { yaml } = convertBitfield(JSON.stringify([{ name: 'a: b\n- c # x', bits: 2, attr: '"}\n- bits: 9' }]));
    const r = parseRegister(yaml);
    expect(r.fields).toHaveLength(1);
    expect(r.fields[0]!.name).toBe('a: b\n- c # x');
  });
  it('is pointed to from the timing converter, which refuses a register diagram', () => {
    expect(() => convertWaveDrom('{ reg: [] }')).toThrow(/lore import-bitfield/);
  });
});

describe('lore import-bitfield', () => {
  const run = (args: string[], input?: string) => spawnSync('node', ['bin/lore.mjs', 'import-bitfield', ...args], { input, encoding: 'utf8' });
  const built = (() => { try { execFileSync('test', ['-f', 'dist/server/importCli.mjs']); return true; } catch { return false; } })();
  it.skipIf(!built)('prints a register block, in the three forms, with warnings on standard error', () => {
    const input = '[{"name":"A","bits":8,"rotate":90}]';
    const r = run(['-'], input);
    expect(r.status).toBe(0);
    expect(r.stdout.startsWith('```register\n')).toBe(true);
    expect(r.stdout.trimEnd().endsWith('```')).toBe(true);
    expect(r.stderr).toContain('warning: "rotate" is carried across only as "never"');
    expect(run(['-', '--as', 'asciidoc'], input).stdout.startsWith('[source,register]\n----\n')).toBe(true);
    expect(run(['-', '--as', 'yaml'], input).stdout.startsWith('fields:')).toBe(true);
  });
  it.skipIf(!built)('exits with 2 for a request that cannot be met, and 1 for a diagram it cannot read', () => {
    expect(run([]).status).toBe(2);
    expect(run(['nope.json']).status).toBe(2);
    expect(run(['-'], '{ signal: [] }').status).toBe(1);
    expect(run(['--help']).stdout).toContain('usage: lore import-bitfield');
    expect(spawnSync('node', ['bin/lore.mjs', 'import-wavedrom', '--help'], { encoding: 'utf8' }).stdout).toContain('usage: lore import-wavedrom');
  });
});
