import { describe, expect, it } from 'vitest';
import { StringStream } from '@codemirror/language';
import { asciidocParser } from '../src/client/asciidoc.ts';

/** Runs the parser over a whole document and returns [text, token] pairs per line, dropping unstyled text. */
function tokens(doc: string): Array<Array<[string, string]>> {
  let state = asciidocParser.startState!(2);
  return doc.split('\n').map(line => {
    const out: Array<[string, string]> = [];
    const stream = new StringStream(line, 2, 2);
    while (!stream.eol()) {
      const start = stream.pos;
      const type = asciidocParser.token(stream, state);
      if (stream.pos === start) throw new Error(`no progress on "${line}" at ${start}`);   // would hang the editor
      if (type) out.push([line.slice(start, stream.pos), type]);
    }
    return out;
  });
}
const flat = (doc: string) => tokens(doc).flat();

describe('AsciiDoc highlighting', () => {
  it('colours titles by level', () => {
    expect(flat('= Title\n== Section\n====== Deep')).toEqual([['= Title', 'heading1'], ['== Section', 'heading2'], ['====== Deep', 'heading6']]);
  });
  it('tells a four-equals delimiter from a heading', () => {
    expect(flat('====')).toEqual([['====', 'contentSeparator']]);
    expect(flat('==== Level four')).toEqual([['==== Level four', 'heading4']]);
  });
  it('colours attribute entries, block attributes, anchors and block titles', () => {
    expect(flat(':author: Someone\n[source,js]\n[[anchor-id]]\n.A block title')).toEqual([
      [':author: Someone', 'meta'], ['[source,js]', 'processingInstruction'], ['[[anchor-id]]', 'processingInstruction'], ['.A block title', 'strong']]);
  });
  it('colours comments, single-line and block', () => {
    expect(flat('// one line\ntext')).toEqual([['// one line', 'comment']]);
    expect(tokens('////\nhidden *not bold*\n////\n*bold*').map(l => l.map(t => t[1]))).toEqual([['comment'], ['comment'], ['comment'], ['strong']]);
  });
  it('treats listing blocks as code until the same delimiter closes them', () => {
    const rows = tokens('----\nconst a = *b*;\n-----\n----\nafter *bold*');
    expect(rows[0]).toEqual([['----', 'contentSeparator']]);
    expect(rows[1]).toEqual([['const a = *b*;', 'monospace']]);
    expect(rows[2]).toEqual([['-----', 'monospace']]);                     // a longer line does not close it
    expect(rows[3]).toEqual([['----', 'contentSeparator']]);              // this one does
    expect(rows[4]).toEqual([['*bold*', 'strong']]);                     // back to normal text
  });
  it('colours list markers and admonition labels', () => {
    expect(flat('* item\n** nested\n. step\n1. numbered\nNOTE: careful')).toEqual([
      ['* ', 'list'], ['** ', 'list'], ['. ', 'list'], ['1. ', 'list'], ['NOTE:', 'keyword']]);
  });
  it('colours inline formatting at word starts only', () => {
    expect(flat('a *bold* and _it_ and `code`')).toEqual([['*bold*', 'strong'], ['_it_', 'emphasis'], ['`code`', 'monospace']]);
    expect(flat('snake_case_name and 2*3*4')).toEqual([]);                  // inside a word: not emphasis
  });
  it('colours links, macros, cross references and attribute references', () => {
    expect(flat('See https://example.com/x[site], link:other.adoc[other], <<anchor>> and {attr-name}.')).toEqual([
      ['https://example.com/x[site]', 'url'], ['link:other.adoc[other]', 'link'], ['<<anchor>>', 'link'], ['{attr-name}', 'variableName']]);
    expect(flat('include::part.adoc[]\nimage::pic.png[Alt]')).toEqual([['include::part.adoc[]', 'link'], ['image::pic.png[Alt]', 'link']]);
  });
  it('always makes progress, whatever it is given', () => {
    const awkward = ['*', '**', '_', '`', '+++', '<<', '{', '[', ']', ':', '::', '== ', '=', '|===', ',===', '\\', '日本語 *太字*', '\t', '', '    ', 'link:', 'https://', '[[', '[[]]', '<<>>'];
    for (const line of awkward) expect(() => tokens(line), JSON.stringify(line)).not.toThrow();
    const long = ('word *x* _y_ `z` ' + 'a'.repeat(50) + ' ').repeat(500);
    expect(() => tokens(long)).not.toThrow();
  });
});
