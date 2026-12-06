import {
  daoId,
  graphNode,
  location,
  tableId,
  type Crud,
  type GraphNode,
} from './model';
import { crudFromTag, tableCruds } from './sqlTableExtractor';

const COMMENT = /<!--[\s\S]*?-->/g;
const MAPPER_NS = /<mapper\b[^>]*\bnamespace\s*=\s*["']([^"']+)["']/is;
const SQL_FRAG = /<sql\b[^>]*\bid\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/sql>/gis;
const STATEMENT = /<(select|insert|update|delete)\b([^>]*)>([\s\S]*?)<\/\1>/gis;
const ATTR_ID = /\bid\s*=\s*["']([^"']+)["']/i;
const INCLUDE = /<include\b[^>]*\brefid\s*=\s*["']([^"']+)["'][^>]*\/?>/gis;
const CDATA = /<!\[CDATA\[([\s\S]*?)]]>/gis;

export interface Statement {
  namespace: string;
  id: string;
  crud: Crud;
  sql: string;
  tables: Set<string>;
  line: number;
  daoNode: GraphNode;
  tableNodes: GraphNode[];
}

export function parseMyBatisXml(file: string, source: string | null | undefined): Statement[] {
  const out: Statement[] = [];
  if (!source || source.trim() === '') {
    return out;
  }
  const cleaned = source.replace(COMMENT, (m) => ' '.repeat(m.length));
  const nsMatch = MAPPER_NS.exec(cleaned);
  if (!nsMatch) {
    return out;
  }
  const namespace = nsMatch[1].trim();
  const simple = simpleName(namespace);

  const fragments = new Map<string, string>();
  SQL_FRAG.lastIndex = 0;
  let frag: RegExpExecArray | null;
  while ((frag = SQL_FRAG.exec(cleaned)) !== null) {
    fragments.set(frag[1], unwrapCdata(frag[2]));
  }

  STATEMENT.lastIndex = 0;
  let st: RegExpExecArray | null;
  while ((st = STATEMENT.exec(cleaned)) !== null) {
    const tag = st[1].toLowerCase();
    const attrs = st[2];
    const idMatch = ATTR_ID.exec(attrs);
    if (!idMatch) {
      continue;
    }
    const id = idMatch[1].trim();
    const body = unwrapCdata(st[3]);
    const sql = expandIncludes(body, fragments);
    const crud = crudFromTag(tag);
    const cruds = tableCruds(sql);
    const tables = new Set(cruds.keys());
    const line = lineAt(cleaned, st.index);
    const sqlPreview = compact(sql, 120);
    const daoNodeId = daoId(simple, id);
    const daoNode = graphNode(daoNodeId, simple, id, sqlPreview, location(file, line));
    const tableNodes: GraphNode[] = [];
    for (const [table, tableCrud] of cruds) {
      const tid = tableId(table, tableCrud);
      tableNodes.push(graphNode(tid, table, tableCrud, '', location(file, line)));
    }
    out.push({
      namespace,
      id,
      crud,
      sql,
      tables,
      line,
      daoNode,
      tableNodes,
    });
  }
  return out;
}

function expandIncludes(body: string, fragments: Map<string, string>): string {
  let current = body;
  for (let i = 0; i < 8; i++) {
    INCLUDE.lastIndex = 0;
    if (!INCLUDE.test(current)) {
      break;
    }
    INCLUDE.lastIndex = 0;
    current = current.replace(INCLUDE, (_m, ref: string) => {
      const local = ref.includes('.') ? ref.substring(ref.lastIndexOf('.') + 1) : ref;
      return fragments.get(local) ?? fragments.get(ref) ?? ' ';
    });
  }
  return current;
}

function unwrapCdata(body: string | null | undefined): string {
  if (body == null) {
    return '';
  }
  return body.replace(CDATA, (_m, inner: string) => inner);
}

function simpleName(fqcn: string): string {
  const dot = fqcn.lastIndexOf('.');
  return dot < 0 ? fqcn : fqcn.substring(dot + 1);
}

function compact(sql: string, max: number): string {
  const one = sql.replace(/\s+/g, ' ').trim();
  if (one.length <= max) {
    return one;
  }
  return `${one.substring(0, max - 1)}…`;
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
