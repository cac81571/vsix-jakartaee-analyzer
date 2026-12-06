import { formatMethodLabel } from './methodLabel';
import {
  beanId,
  daoId,
  graphNode,
  location,
  serviceId,
  tableId,
  type Crud,
  type JakartaModel,
} from './model';
import { crudFromTag, tableCruds } from './sqlTableExtractor';

const PACKAGE = /^\s*package\s+([\w.]+)\s*;/m;
const NAMED = /@(?:Named|ManagedBean)\s*(?:\(\s*(?:name\s*=\s*)?"([^"]+)"\s*\))?/;
const TYPE_DECL = /(?:^|\s)(class|interface|enum|record)\s+(\w+)/;
const IMPLEMENTS = /\bimplements\s+([^{]+)/;
const INJECT_FIELD =
  /@(?:Inject|EJB|ManagedProperty)\b[^;]*?\b([A-Z][\w$]*)\s+([a-zA-Z_][\w$]*)\s*;/gs;
const CTOR_INJECT = /@Inject\b[^\{]*?\(([^)]*)\)/gs;
const CTOR_PARAM = /\b([A-Z][\w$]*)\s+([a-zA-Z_][\w$]*)\b/g;
const METHOD =
  /^[ \t]*(?:(?:public|protected|private|static|final|abstract|default|synchronized|native|strictfp)\s+)*(?:<[^;{]+>\s+)?(?:([\w.$]+(?:\s*<[^;{]+>)?(?:\s*\[\])*)\s+)?(\w+)\s*\(([^;{]*)\)\s*(?:throws\s+[^{;]+)?\s*(\{|;)/gm;
const CALL = /\b([a-zA-Z_][\w$]*)\.([a-zA-Z_][\w$]*)\s*\(/g;
const SQLSESSION =
  /sqlSession\.(?:selectList|selectOne|selectMap|insert|update|delete)\s*\(\s*"([^"]+)"/g;
const ANN_SQL = /@(Select|Insert|Update|Delete)\s*\(\s*"((?:\\.|[^"\\])*)"/g;
const MAPPER_ANN = /@Mapper\b/;

export type Kind = 'BEAN' | 'SERVICE' | 'SERVICE_IMPL' | 'DAO' | 'OTHER';

export interface Injected {
  type: string;
  field: string;
}

export interface Call {
  field: string;
  method: string;
  line: number;
}

export interface MethodInfo {
  name: string;
  label: string;
  line: number;
  abstractOrInterface: boolean;
  calls: Call[];
  sqlSessionKeys: string[];
  annotationSql: string | null;
  annotationCrud: Crud | null;
}

export interface TypeInfo {
  file: string;
  packageName: string;
  simpleName: string;
  fqcn: string;
  kind: Kind;
  named: string | null;
  interfaces: string[];
  injected: Injected[];
  methods: MethodInfo[];
}

export function parseJava(file: string, source: string | null | undefined): TypeInfo | null {
  if (!source || source.trim() === '') {
    return null;
  }
  const packageName = firstGroup(PACKAGE, source, '');
  const typeMatch = TYPE_DECL.exec(source);
  if (!typeMatch) {
    return null;
  }
  const isInterface = typeMatch[1] === 'interface';
  const simple = typeMatch[2];
  const fqcn = packageName === '' ? simple : `${packageName}.${simple}`;

  let named: string | null = null;
  const namedMatch = NAMED.exec(source);
  if (namedMatch) {
    named = namedMatch[1];
    if (named == null || named.trim() === '') {
      named = decapitalize(simple);
    }
  }

  const interfaces: string[] = [];
  const impl = IMPLEMENTS.exec(source);
  if (impl) {
    for (const part of impl[1].split(',')) {
      const t = simpleType(part.trim());
      if (t.length > 0) {
        interfaces.push(t);
      }
    }
  }

  const injected: Injected[] = [];
  INJECT_FIELD.lastIndex = 0;
  let inj: RegExpExecArray | null;
  while ((inj = INJECT_FIELD.exec(source)) !== null) {
    injected.push({ type: inj[1], field: inj[2] });
  }
  CTOR_INJECT.lastIndex = 0;
  let ctor: RegExpExecArray | null;
  while ((ctor = CTOR_INJECT.exec(source)) !== null) {
    CTOR_PARAM.lastIndex = 0;
    let param: RegExpExecArray | null;
    while ((param = CTOR_PARAM.exec(ctor[1])) !== null) {
      injected.push({ type: param[1], field: param[2] });
    }
  }

  const fieldTypes = new Map<string, string>();
  for (const i of injected) {
    fieldTypes.set(i.field, i.type);
  }

  const kind = classify(simple, named, isInterface, MAPPER_ANN.test(source), interfaces);
  const methods = parseMethods(source, fieldTypes, isInterface, simple);

  return {
    file,
    packageName,
    simpleName: simple,
    fqcn,
    kind,
    named,
    interfaces,
    injected,
    methods,
  };
}

export function contribute(model: JakartaModel, info: TypeInfo | null | undefined): void {
  if (!model || !info) {
    return;
  }
  const file = info.file;
  switch (info.kind) {
    case 'BEAN':
      contributeBean(model, info, file);
      break;
    case 'SERVICE':
    case 'SERVICE_IMPL':
      contributeService(model, info, file);
      break;
    case 'DAO':
      contributeDao(model, info, file);
      break;
    default:
      if ((info.interfaces.length > 0 || info.injected.length > 0) && looksLikeServiceImpl(info)) {
        contributeService(model, info, file);
      }
      break;
  }
}

function contributeBean(model: JakartaModel, info: TypeInfo, file: string): void {
  for (const method of info.methods) {
    if (isAccessor(method.name)) {
      continue;
    }
    const classId = beanId(info.simpleName, method.name);
    model.put(graphNode(classId, info.simpleName, method.label, '', location(file, method.line)));
    if (info.named != null) {
      model.alias(beanId(info.named, method.name), classId);
    }
    for (const call of method.calls) {
      const type = typeOf(info, call.field);
      if (type == null) {
        continue;
      }
      if (isServiceType(type) || isDaoType(type)) {
        const target = isDaoType(type)
          ? daoId(type, call.method)
          : serviceId(serviceKey(type), call.method);
        if (isDaoType(type)) {
          model.put(graphNode(target, type, call.method, '', location(file, call.line)));
        } else {
          model.put(graphNode(target, serviceKey(type), call.method, '', location(file, call.line)));
        }
        model.link(classId, target);
      }
    }
  }
}

function contributeService(model: JakartaModel, info: TypeInfo, file: string): void {
  const serviceName = serviceDisplayName(info);
  for (const method of info.methods) {
    if (isAccessor(method.name)) {
      continue;
    }
    const sid = serviceId(serviceName, method.name);
    const serviceNode = graphNode(sid, serviceName, method.label, '', location(file, method.line));
    if (info.kind === 'SERVICE_IMPL') {
      model.putForce(serviceNode);
    } else {
      model.put(serviceNode);
    }
    if (serviceName !== info.simpleName) {
      model.alias(serviceId(info.simpleName, method.name), sid);
    }
    for (const iface of info.interfaces) {
      model.alias(serviceId(iface, method.name), sid);
    }
    for (const call of method.calls) {
      const type = typeOf(info, call.field);
      if (type == null || !isDaoType(type)) {
        continue;
      }
      const did = daoId(type, call.method);
      model.put(graphNode(did, type, call.method, '', location(file, call.line)));
      model.link(sid, did);
    }
    for (const key of method.sqlSessionKeys) {
      linkSqlSession(model, sid, key, file, method.line);
    }
  }
}

function contributeDao(model: JakartaModel, info: TypeInfo, file: string): void {
  for (const method of info.methods) {
    const did = daoId(info.simpleName, method.name);
    const sql = method.annotationSql == null ? '' : compact(method.annotationSql, 120);
    model.put(graphNode(did, info.simpleName, method.label, sql, location(file, method.line)));
    for (const key of method.sqlSessionKeys) {
      const stmt = key.includes('.') ? key.substring(key.lastIndexOf('.') + 1) : key;
      const type = key.includes('.')
        ? simpleName(key.substring(0, key.lastIndexOf('.')))
        : info.simpleName;
      const xmlId = daoId(type, stmt);
      if (!(xmlId.layer === did.layer && xmlId.key === did.key)) {
        model.alias(did, xmlId);
      }
    }
    if (method.annotationSql != null && method.annotationSql.trim() !== '') {
      for (const [table, tableCrud] of tableCruds(method.annotationSql)) {
        const tid = tableId(table, tableCrud);
        model.put(graphNode(tid, table, tableCrud, '', location(file, method.line)));
        model.link(did, tid);
      }
    }
  }
}

function linkSqlSession(
  model: JakartaModel,
  from: ReturnType<typeof serviceId>,
  key: string,
  file: string,
  line: number,
): void {
  const stmt = key.includes('.') ? key.substring(key.lastIndexOf('.') + 1) : key;
  const type = key.includes('.')
    ? simpleName(key.substring(0, key.lastIndexOf('.')))
    : stmt;
  const did = daoId(type, stmt);
  model.put(graphNode(did, type, stmt, '', location(file, line)));
  model.link(from, did);
}

function parseMethods(
  source: string,
  fieldTypes: Map<string, string>,
  isInterface: boolean,
  typeName: string,
): MethodInfo[] {
  const methods: MethodInfo[] = [];
  const code = maskCommentsAndStrings(source);
  METHOD.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = METHOD.exec(code)) !== null) {
    const returnType = m[1];
    const name = m[2];
    const params = m[3] ?? '';
    if (
      name == null ||
      name === 'if' ||
      name === 'for' ||
      name === 'while' ||
      name === 'switch' ||
      name === 'catch' ||
      name === 'return'
    ) {
      continue;
    }
    const constructor = returnType == null && name === typeName;
    const noBody = m[4] === ';';
    const start = m.index + m[0].length;
    const line = lineAt(source, m.index + m[0].indexOf(name));
    let body = '';
    if (!noBody) {
      const openBrace = start - 1;
      const end = matchingBrace(code, openBrace);
      if (end > start) {
        body = code.substring(start, end);
      }
    }
    const calls: Call[] = [];
    CALL.lastIndex = 0;
    let call: RegExpExecArray | null;
    while ((call = CALL.exec(body)) !== null) {
      const field = call[1];
      if (!fieldTypes.has(field)) {
        continue;
      }
      const callLine = lineAt(source, start + call.index);
      calls.push({ field, method: call[2], line: Math.max(line, callLine) });
    }
    const sqlKeys: string[] = [];
    const bodyEnd = noBody ? m.index + m[0].length : matchingBrace(code, start - 1);
    const region = sourceRegion(source, m.index, bodyEnd);
    SQLSESSION.lastIndex = 0;
    let ss: RegExpExecArray | null;
    while ((ss = SQLSESSION.exec(region)) !== null) {
      sqlKeys.push(ss[1]);
    }
    let annSql: string | null = null;
    let annCrud: Crud | null = null;
    const lookBehind = Math.max(0, m.index - 400);
    const ahead = source.substring(lookBehind, m.index);
    ANN_SQL.lastIndex = 0;
    let lastTag: string | null = null;
    let lastSql: string | null = null;
    let ann: RegExpExecArray | null;
    while ((ann = ANN_SQL.exec(ahead)) !== null) {
      lastTag = ann[1];
      lastSql = unescape(ann[2]);
    }
    if (lastTag != null) {
      annSql = lastSql;
      annCrud = crudFromTag(lastTag);
    }
    const label = formatMethodLabel(name, params, returnType, constructor);
    methods.push({
      name,
      label,
      line,
      abstractOrInterface: isInterface || noBody,
      calls,
      sqlSessionKeys: sqlKeys,
      annotationSql: annSql,
      annotationCrud: annCrud,
    });
  }
  return methods;
}

function sourceRegion(source: string, from: number, to: number): string {
  const end = to < 0 ? Math.min(source.length, from + 400) : Math.min(source.length, to);
  const start = Math.max(0, from);
  if (start >= end) {
    return '';
  }
  return source.substring(start, end);
}

function classify(
  simple: string,
  named: string | null,
  isInterface: boolean,
  mapperAnn: boolean,
  interfaces: string[],
): Kind {
  if (named != null) {
    return 'BEAN';
  }
  if (mapperAnn || isDaoType(simple)) {
    return 'DAO';
  }
  if (simple.endsWith('ServiceImpl') || interfaces.some(isServiceType)) {
    return 'SERVICE_IMPL';
  }
  if (isServiceType(simple) || (isInterface && simple.endsWith('Service'))) {
    return 'SERVICE';
  }
  if (simple.endsWith('Bean')) {
    return 'BEAN';
  }
  return 'OTHER';
}

function looksLikeServiceImpl(info: TypeInfo): boolean {
  for (const i of info.injected) {
    if (isDaoType(i.type)) {
      return true;
    }
  }
  return info.simpleName.endsWith('Service') || info.simpleName.endsWith('ServiceImpl');
}

function serviceDisplayName(info: TypeInfo): string {
  for (const iface of info.interfaces) {
    if (isServiceType(iface)) {
      return iface;
    }
  }
  if (info.simpleName.endsWith('ServiceImpl')) {
    return info.simpleName.substring(0, info.simpleName.length - 4);
  }
  return info.simpleName;
}

function serviceKey(type: string): string {
  return type.endsWith('ServiceImpl') ? type.substring(0, type.length - 4) : type;
}

function typeOf(info: TypeInfo, field: string): string | null {
  for (const i of info.injected) {
    if (i.field === field) {
      return i.type;
    }
  }
  return null;
}

function isServiceType(type: string | null | undefined): boolean {
  return type != null && (type.endsWith('Service') || type.endsWith('ServiceImpl'));
}

function isDaoType(type: string | null | undefined): boolean {
  if (type == null) {
    return false;
  }
  return (
    type.endsWith('Mapper') ||
    type.endsWith('Dao') ||
    type.endsWith('DAO') ||
    type.endsWith('Repository')
  );
}

function isAccessor(name: string): boolean {
  return name.startsWith('get') || name.startsWith('set') || name.startsWith('is');
}

function simpleType(raw: string): string {
  const t = raw.replace(/<.*?>/g, '').trim();
  const dot = t.lastIndexOf('.');
  return dot < 0 ? t : t.substring(dot + 1);
}

function simpleName(fqcn: string): string {
  const dot = fqcn.lastIndexOf('.');
  return dot < 0 ? fqcn : fqcn.substring(dot + 1);
}

function firstGroup(pattern: RegExp, source: string, fallback: string): string {
  const m = pattern.exec(source);
  return m ? m[1] : fallback;
}

function decapitalize(name: string): string {
  if (!name) {
    return name;
  }
  return name.charAt(0).toLowerCase() + name.substring(1);
}

function compact(sql: string, max: number): string {
  const one = sql.replace(/\s+/g, ' ').trim();
  if (one.length <= max) {
    return one;
  }
  return `${one.substring(0, max - 1)}…`;
}

function unescape(s: string): string {
  return s.replace(/\\"/g, '"').replace(/\\n/g, '\n').replace(/\\\\/g, '\\');
}

function lineAt(text: string, index: number): number {
  let line = 1;
  const end = Math.min(Math.max(0, index), text.length);
  for (let i = 0; i < end; i++) {
    if (text.charAt(i) === '\n') {
      line++;
    }
  }
  return line;
}

function matchingBrace(code: string, openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < code.length; i++) {
    const c = code.charAt(i);
    if (c === '{') {
      depth++;
    } else if (c === '}') {
      depth--;
      if (depth === 0) {
        return i;
      }
    }
  }
  return -1;
}

/** Same length as input; comments/strings become spaces (newlines kept). */
export function maskCommentsAndStrings(src: string): string {
  let out = '';
  let lineComment = false;
  let blockComment = false;
  let string = false;
  let textBlock = false;
  let chr = false;
  for (let i = 0; i < src.length; i++) {
    const c = src.charAt(i);
    const n = i + 1 < src.length ? src.charAt(i + 1) : '';
    if (lineComment) {
      if (c === '\n') {
        lineComment = false;
        out += '\n';
      } else {
        out += ' ';
      }
      continue;
    }
    if (blockComment) {
      if (c === '*' && n === '/') {
        out += '  ';
        i++;
        blockComment = false;
      } else {
        out += c === '\n' ? '\n' : ' ';
      }
      continue;
    }
    if (textBlock) {
      if (c === '"' && n === '"' && i + 2 < src.length && src.charAt(i + 2) === '"') {
        out += '   ';
        i += 2;
        textBlock = false;
      } else {
        out += c === '\n' ? '\n' : ' ';
      }
      continue;
    }
    if (string) {
      if (c === '\\' && n !== '') {
        out += '  ';
        i++;
      } else if (c === '"') {
        out += ' ';
        string = false;
      } else {
        out += c === '\n' ? '\n' : ' ';
      }
      continue;
    }
    if (chr) {
      if (c === '\\' && n !== '') {
        out += '  ';
        i++;
      } else if (c === "'") {
        out += ' ';
        chr = false;
      } else {
        out += ' ';
      }
      continue;
    }
    if (c === '/' && n === '/') {
      out += '  ';
      i++;
      lineComment = true;
      continue;
    }
    if (c === '/' && n === '*') {
      out += '  ';
      i++;
      blockComment = true;
      continue;
    }
    if (c === '"' && n === '"' && i + 2 < src.length && src.charAt(i + 2) === '"') {
      out += '   ';
      i += 2;
      textBlock = true;
      continue;
    }
    if (c === '"') {
      out += ' ';
      string = true;
      continue;
    }
    if (c === "'") {
      out += ' ';
      chr = true;
      continue;
    }
    out += c;
  }
  return out;
}
