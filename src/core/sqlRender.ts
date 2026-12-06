/**
 * MyBatis dynamic SQL → readable SQL (ported from vsix-jakarta-analyzer).
 * - Expand <include refid> (with <property> substitution)
 * - Fill <where>/<set>/<trim>/<foreach> prefix/open/close
 * - Keep all <if>/<choose> branches
 * - Drop <selectKey>, unwrap CDATA, decode entities
 */

export type FragmentResolver = (refid: string, currentNs: string) => string | undefined;

export function renderSql(
  body: string,
  ns: string,
  resolve: FragmentResolver,
): string {
  const expanded = expandIncludes(body, ns, resolve, 0, {});
  let sql = expanded
    .replace(/<selectKey\b[\s\S]*?<\/selectKey\s*>/gi, '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_s, inner: string) =>
      inner.replace(/</g, '\u0001'),
    );
  sql = processTags(sql).replace(/\u0001/g, '<');
  sql = decodeXmlEntities(sql);
  return normalize(sql);
}

export function oneLine(sql: string, max = 80): string {
  const s = sql.replace(/\s+/g, ' ').trim();
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}

function attr(attrs: string, name: string): string | undefined {
  const m = new RegExp(`\\b${name}\\s*=\\s*(["'])([\\s\\S]*?)\\1`).exec(attrs);
  return m ? m[2] : undefined;
}

function expandIncludes(
  body: string,
  ns: string,
  resolve: FragmentResolver,
  depth: number,
  props: Record<string, string>,
): string {
  if (depth > 10) {
    return body;
  }
  return body.replace(
    /<include\b([^>]*?)(?:\/>|>([\s\S]*?)<\/include\s*>)/gi,
    (_s, attrs: string, inner?: string) => {
      const refid = attr(attrs, 'refid');
      if (!refid) {
        return '';
      }
      const localProps: Record<string, string> = { ...props };
      if (inner) {
        for (const p of inner.matchAll(/<property\b([^>]*)\/?>/gi)) {
          const n = attr(p[1], 'name');
          const v = attr(p[1], 'value');
          if (n !== undefined && v !== undefined) {
            localProps[n] = v;
          }
        }
      }
      const resolvedId = refid.replace(
        /\$\{(\w+)\}/g,
        (s0, k: string) => localProps[k] ?? s0,
      );
      const frag = resolve(resolvedId, ns);
      if (!frag) {
        return ` /* include ${resolvedId} unresolved */ `;
      }
      const fragNs = resolvedId.includes('.')
        ? resolvedId.slice(0, resolvedId.lastIndexOf('.'))
        : ns;
      let fb = frag.replace(
        /\$\{(\w+)\}/g,
        (s0, k: string) => localProps[k] ?? s0,
      );
      fb = expandIncludes(fb, fragNs, resolve, depth + 1, localProps);
      return ` ${fb} `;
    },
  );
}

function processTags(sql: string): string {
  const stack: string[] = [];
  return sql.replace(
    /<(\/?)([\w:]+)([^>]*?)(\/?)>/g,
    (_s, closing: string, tag: string, attrs: string, self: string) => {
      const t = tag.toLowerCase();
      if (self) {
        return ' ';
      }
      if (closing) {
        return ` ${stack.pop() ?? ''} `;
      }
      let open = '';
      let close = '';
      switch (t) {
        case 'where':
          open = 'WHERE';
          break;
        case 'set':
          open = 'SET';
          break;
        case 'trim':
          open = attr(attrs, 'prefix') ?? '';
          close = attr(attrs, 'suffix') ?? '';
          break;
        case 'foreach':
          open = attr(attrs, 'open') ?? '';
          close = attr(attrs, 'close') ?? '';
          break;
      }
      stack.push(close);
      return ` ${open} `;
    },
  );
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function normalize(sql: string): string {
  return sql
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/\s{2,}/g, ' '))
    .filter((l) => l.length > 0)
    .join('\n');
}

/** Build a local-file fragment resolver from id → body map. */
export function localFragmentResolver(
  fragments: Map<string, string>,
  namespace: string,
): FragmentResolver {
  return (refid: string, _currentNs: string) => {
    if (fragments.has(refid)) {
      return fragments.get(refid);
    }
    const local = refid.includes('.') ? refid.slice(refid.lastIndexOf('.') + 1) : refid;
    if (fragments.has(local)) {
      return fragments.get(local);
    }
    const prefixed = `${namespace}.${local}`;
    return fragments.get(prefixed);
  };
}
