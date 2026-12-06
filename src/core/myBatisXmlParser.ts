import {
  daoId,
  graphNode,
  location,
  tableId,
  type Crud,
  type GraphNode,
} from './model';
import { crudFromTag, tableCruds } from './sqlTableExtractor';
import { localFragmentResolver, oneLine, renderSql } from './sqlRender';

const COMMENT = /<!--[\s\S]*?-->/g;
const MAPPER_NS = /<mapper\b[^>]*\bnamespace\s*=\s*["']([^"']+)["']/is;
const SQL_FRAG = /<sql\b[^>]*\bid\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/sql>/gis;
const STATEMENT = /<(select|insert|update|delete)\b([^>]*)>([\s\S]*?)<\/\1>/gis;
const ATTR_ID = /\bid\s*=\s*["']([^"']+)["']/i;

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
    fragments.set(frag[1], frag[2]);
  }

  const resolve = localFragmentResolver(fragments, namespace);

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
    const sql = renderSql(st[3], namespace, resolve);
    const crud = crudFromTag(tag);
    const cruds = tableCruds(sql);
    const tables = new Set(cruds.keys());
    const line = lineAt(cleaned, st.index);
    const sqlPreview = oneLine(sql, 120);
    const daoNodeId = daoId(simple, id);
    const daoNode = graphNode(
      daoNodeId,
      simple,
      id,
      sqlPreview,
      location(file, line),
      sql,
    );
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

function simpleName(fqcn: string): string {
  const dot = fqcn.lastIndexOf('.');
  return dot < 0 ? fqcn : fqcn.substring(dot + 1);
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
