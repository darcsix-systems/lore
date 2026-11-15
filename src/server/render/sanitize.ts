import { defaultSchema } from 'rehype-sanitize';
import type { Options } from 'rehype-sanitize';

const CLASS_TOKEN = /^[A-Za-z0-9_-]+$/;
const base = defaultSchema;

/**
 * Allow-list for everything an author can write. Output is further constrained
 * by the page's Content-Security-Policy, so this is one of two layers.
 * Math and highlighted code are produced AFTER sanitising, by trusted code.
 */
export const schema: Options = {
  ...base,
  clobber: [],                       // ids are kept as written, so anchors and links agree
  clobberPrefix: '',
  strip: ['script', 'style', 'noscript', 'template', 'title', 'textarea', 'head'],
  tagNames: [
    ...(base.tagNames ?? []).filter(t => t !== 'picture' && t !== 'source'),
    'caption', 'colgroup', 'col', 'figure', 'figcaption', 'mark', 'abbr', 'small',
    'cite', 'dfn', 'time', 'wbr', 'bdo',
  ],
  attributes: {
    '*': ['id', 'lang', 'dir', 'title', ['className', CLASS_TOKEN]],
    a: ['href'],
    img: ['src', 'alt', 'width', 'height'],
    td: ['align', 'colSpan', 'rowSpan', 'headers'],
    th: ['align', 'colSpan', 'rowSpan', 'headers', 'scope'],
    col: [['style', /^width:\s*[0-9.]+%;?$/]],
    colgroup: [],
    ol: ['start', 'reversed'],
    li: ['value'],
    details: ['open'],
    input: [['type', 'checkbox'], ['disabled', true], 'checked'],
    code: [['className', CLASS_TOKEN]],
    time: ['dateTime'],
    q: ['cite'],
    blockquote: ['cite'],
    del: ['cite'],
    ins: ['cite'],
    // Footnote markers produced by remark-rehype.
    sup: [],
    section: [['dataFootnotes', true]],
  },
  protocols: {
    href: ['http', 'https', 'mailto', 'repo'],   // repo:// is resolved (or removed) by rewriteLinks
    src: ['http', 'https', 'data'],
    cite: ['http', 'https'],
  },
};
