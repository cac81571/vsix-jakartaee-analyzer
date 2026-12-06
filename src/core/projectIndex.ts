import * as fs from 'fs';
import * as path from 'path';
import { contribute, parseJava, type TypeInfo } from './javaCallParser';
import { beanId, daoId, JakartaModel, normalizePath } from './model';
import { parseMyBatisXml } from './myBatisXmlParser';
import { parseXhtml } from './xhtmlCallParser';

const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'target',
  'build',
  '.idea',
  '.vscode',
  'out',
  'dist',
  '.cursor',
]);

const MAX_FILES = 20_000;

interface CacheEntry {
  mtime: number;
  text: string;
}

const CACHE = new Map<string, CacheEntry>();

export function resolveProjectRoot(
  file: string | null | undefined,
  workspaceFolders: string[] = [],
): string | null {
  if (!file) {
    return null;
  }
  const abs = normalizePath(path.resolve(file));
  let best: string | null = null;
  for (const folder of workspaceFolders) {
    const root = normalizePath(path.resolve(folder));
    const prefix = root.endsWith('/') ? root : `${root}/`;
    if ((abs === root || abs.startsWith(prefix)) && (best == null || root.length > best.length)) {
      best = root;
    }
  }
  if (best != null) {
    return best;
  }
  let p = fs.existsSync(abs) && fs.statSync(abs).isDirectory() ? abs : path.dirname(abs);
  while (p) {
    if (fs.existsSync(path.join(p, 'src', 'main')) && fs.statSync(path.join(p, 'src', 'main')).isDirectory()) {
      return normalizePath(p);
    }
    const parent = path.dirname(p);
    if (parent === p) {
      break;
    }
    p = parent;
  }
  const fallback = fs.existsSync(abs) && fs.statSync(abs).isDirectory() ? abs : path.dirname(abs);
  return normalizePath(fallback);
}

export function build(projectRoot: string | null | undefined): JakartaModel {
  const model = new JakartaModel();
  if (!projectRoot || !fs.existsSync(projectRoot) || !fs.statSync(projectRoot).isDirectory()) {
    return model;
  }
  const files = listFiles(projectRoot);
  const javaTypes: TypeInfo[] = [];
  for (const file of files) {
    const name = path.basename(file);
    const lower = name.toLowerCase();
    if (lower.endsWith('.xhtml')) {
      const text = readCached(file);
      for (const binding of parseXhtml(file, text)) {
        model.put(binding.node);
        model.link(binding.node.id, beanId(binding.bean, binding.method));
      }
    } else if (lower.endsWith('.xml') && isMapperXml(name, file)) {
      const text = readCached(file);
      for (const st of parseMyBatisXml(file, text)) {
        model.put(st.daoNode);
        model.alias(daoId(simpleName(st.namespace), st.id), st.daoNode.id);
        for (const table of st.tableNodes) {
          model.put(table);
          model.link(st.daoNode.id, table.id);
        }
      }
    } else if (lower.endsWith('.java')) {
      const text = readCached(file);
      const info = parseJava(file, text);
      if (info) {
        javaTypes.push(info);
      }
    }
  }
  for (const info of javaTypes) {
    contribute(model, info);
  }
  return model;
}

function isMapperXml(name: string, file: string): boolean {
  const lower = name.toLowerCase();
  if (lower.endsWith('mapper.xml') || lower.endsWith('dao.xml')) {
    return true;
  }
  const p = file.toLowerCase().replace(/\\/g, '/');
  return p.includes('dao') || p.includes('mapper') || p.includes('mybatis');
}

function simpleName(fqcn: string): string {
  const dot = fqcn.lastIndexOf('.');
  return dot < 0 ? fqcn : fqcn.substring(dot + 1);
}

function listFiles(root: string): string[] {
  const out: string[] = [];
  const stack = [root];
  while (stack.length > 0 && out.length < MAX_FILES) {
    const dir = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (out.length >= MAX_FILES) {
        break;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) {
          stack.push(full);
        }
      } else if (entry.isFile()) {
        out.push(normalizePath(full));
      }
    }
  }
  return out;
}

function readCached(file: string): string {
  const key = normalizePath(path.resolve(file));
  let mtime = 0;
  try {
    mtime = fs.statSync(file).mtimeMs;
  } catch {
    return '';
  }
  const cached = CACHE.get(key);
  if (cached && cached.mtime === mtime) {
    return cached.text;
  }
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    text = '';
  }
  CACHE.set(key, { mtime, text });
  return text;
}

export function clearContentCache(): void {
  CACHE.clear();
}
