import {
  graphNode,
  location,
  xhtmlId,
  type GraphNode,
} from './model';

const COMMENT = /<!--[\s\S]*?-->/g;
const TAG = /<([a-zA-Z0-9:_-]+)([^>]*?)\/?>/gis;
const ATTR = /([a-zA-Z0-9:_-]+)\s*=\s*("([^"]*)"|'([^']*)')/gis;
const EL = /#\{\s*([A-Za-z_][\w$]*)\.([A-Za-z_][\w$]*)\s*(?:\([^)]*\))?\s*}/g;

export interface Binding {
  node: GraphNode;
  bean: string;
  method: string;
}

export function parseXhtml(file: string, source: string | null | undefined): Binding[] {
  const out: Binding[] = [];
  if (!source || source.trim() === '') {
    return out;
  }
  const cleaned = source.replace(COMMENT, (m) => ' '.repeat(m.length));
  const fileName = fileNameOf(file);
  TAG.lastIndex = 0;
  let tag: RegExpExecArray | null;
  while ((tag = TAG.exec(cleaned)) !== null) {
    const attrs = tag[2];
    if (!attrs || attrs.trim() === '') {
      continue;
    }
    let value: string | null = null;
    let actionEl: string | null = null;
    ATTR.lastIndex = 0;
    let attr: RegExpExecArray | null;
    while ((attr = ATTR.exec(attrs)) !== null) {
      const name = attr[1].toLowerCase();
      const raw = attr[3] ?? attr[4];
      if (raw == null) {
        continue;
      }
      if (name === 'value') {
        value = raw.trim();
      } else if (name === 'action' || name === 'actionlistener' || name === 'listener') {
        actionEl = raw.trim();
      }
    }
    if (actionEl == null || !actionEl.includes('#{')) {
      continue;
    }
    EL.lastIndex = 0;
    const el = EL.exec(actionEl);
    if (!el) {
      continue;
    }
    const bean = el[1];
    const method = el[2];
    const line = lineAt(cleaned, tag.index);
    const button = value ?? '';
    const id = xhtmlId(fileName, bean, method, button);
    const node = graphNode(id, fileName, `${bean}.${method}`, button, location(file, line));
    out.push({ node, bean, method });
  }
  return out;
}

function fileNameOf(file: string): string {
  const normalized = file.replace(/\\/g, '/');
  const slash = normalized.lastIndexOf('/');
  return slash < 0 ? normalized : normalized.substring(slash + 1);
}

function lineAt(text: string, index: number): number {
  let line = 1;
  const end = Math.min(index, text.length);
  for (let i = 0; i < end; i++) {
    if (text.charAt(i) === '\n') {
      line++;
    }
  }
  return line;
}
