import { GATES, type Kind, type Side } from './vocab.ts';

/** One pin of a part. `clock` draws the small triangle of a clock input. */
export interface Pin { name: string; side: Side; dir: 'in' | 'out'; clock?: boolean }

/** What decides a part's pins: its kind and the few settings that add or count them. */
export interface PinShape {
  kind: Kind;
  inputs?: number | string[];
  outputs?: number | string[];
  top?: string[];
  bottom?: string[];
  dir?: 'in' | 'out';
  reset?: boolean;
  enable?: boolean;
  qn?: boolean;
  flags?: boolean;
}

const LETTERS = 'abcdefgh';
const count = (n: number | string[] | undefined, fallback: number) => (typeof n === 'number' ? n : fallback);

/** The pins of a part, in order along each side (top to bottom, left to right). */
export function pinsOf(p: PinShape): Pin[] {
  const left = (name: string, clock = false): Pin => ({ name, side: 'left', dir: 'in', clock });
  const right = (name: string): Pin => ({ name, side: 'right', dir: 'out' });
  const bottom = (name: string): Pin => ({ name, side: 'bottom', dir: 'in' });
  if ((GATES as readonly string[]).includes(p.kind)) return [...[...LETTERS].slice(0, count(p.inputs, 2)).map(n => left(n)), right('y')];
  switch (p.kind) {
    case 'not': case 'buf': return [left('a'), right('y')];
    case 'mux': return [...Array.from({ length: count(p.inputs, 2) }, (_, i) => left(`d${i}`)), bottom('s'), right('y')];
    case 'demux': return [left('a'), bottom('s'), ...Array.from({ length: count(p.outputs, 2) }, (_, i) => right(`y${i}`))];
    case 'dff': return [left('d'), ...(p.enable ? [left('en')] : []), left('clk', true), ...(p.reset ? [bottom('rst')] : []), right('q'), ...(p.qn ? [right('qn')] : [])];
    case 'latch': return [left('d'), left('en'), right('q')];
    case 'ram': return [left('addr'), left('din'), left('we'), left('clk', true), right('dout')];
    case 'rom': return [left('addr'), ...(p.enable ? [left('en')] : []), right('dout')];
    case 'fifo': return [left('din'), left('wr'), left('rd'), left('clk', true), right('dout'), right('full'), right('empty')];
    case 'alu': return [left('a'), left('b'), bottom('op'), right('y'), ...(p.flags ? [right('zero'), right('carry')] : [])];
    case 'input': return [right('out')];
    case 'output': return [left('in')];
    case 'port': return p.dir === 'out' ? [left('in')] : [right('out')];
    case 'block': return [
      ...(Array.isArray(p.inputs) ? p.inputs : []).map(n => left(n)),
      ...(Array.isArray(p.top) ? p.top : []).map((n): Pin => ({ name: n, side: 'top', dir: 'in' })),
      ...(Array.isArray(p.outputs) ? p.outputs : []).map(n => right(n)),
      ...(Array.isArray(p.bottom) ? p.bottom : []).map(bottom),
    ];
    case 'module': return [];
  }
  return [];
}
