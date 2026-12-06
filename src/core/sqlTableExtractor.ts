import type { Crud } from './model';

const TABLE = '([a-zA-Z_][\\w$]*(?:\\.[a-zA-Z_][\\w$]*)?)';
const FROM_JOIN = new RegExp(`(?:from|join)\\s+${TABLE}`, 'gi');
const DELETE_FROM = new RegExp(`delete\\s+from\\s+${TABLE}`, 'gi');
const INSERT_INTO = new RegExp(`insert\\s+into\\s+${TABLE}`, 'gi');
const UPDATE = new RegExp(`update\\s+${TABLE}`, 'gi');

/** Table → CRUD; mutation targets override subquery reads. */
export function tableCruds(sql: string | null | undefined): Map<string, Crud> {
  const out = new Map<string, Crud>();
  if (!sql || sql.trim() === '') {
    return out;
  }
  const cleaned = stripNoise(sql);

  for (const match of cleaned.matchAll(FROM_JOIN)) {
    const table = match[1];
    if (!out.has(table)) {
      out.set(table, 'R');
    }
  }
  for (const match of cleaned.matchAll(DELETE_FROM)) {
    out.set(match[1], 'D');
  }
  for (const match of cleaned.matchAll(INSERT_INTO)) {
    out.set(match[1], 'C');
  }
  for (const match of cleaned.matchAll(UPDATE)) {
    out.set(match[1], 'U');
  }
  return out;
}

export function tables(sql: string | null | undefined): Set<string> {
  return new Set(tableCruds(sql).keys());
}

export function crudFromKeyword(sql: string | null | undefined, fallback: Crud): Crud {
  if (sql == null) {
    return fallback;
  }
  const upper = sql.toUpperCase();
  if (upper.includes('INSERT')) {
    return 'C';
  }
  if (upper.includes('DELETE')) {
    return 'D';
  }
  if (upper.includes('UPDATE')) {
    return 'U';
  }
  if (upper.includes('SELECT')) {
    return 'R';
  }
  return fallback;
}

export function crudFromTag(tag: string | null | undefined): Crud {
  if (tag == null) {
    return 'R';
  }
  switch (tag.toLowerCase()) {
    case 'insert':
      return 'C';
    case 'select':
      return 'R';
    case 'update':
      return 'U';
    case 'delete':
      return 'D';
    default:
      return 'R';
  }
}

function stripNoise(sql: string): string {
  let s = sql.replace(/\/\*[\s\S]*?\*\//g, ' ');
  s = s.replace(/--[^\n]*/g, ' ');
  s = s.replace(/#\{[^}]*}/g, ' ? ');
  s = s.replace(/\$\{[^}]*}/g, ' ? ');
  s = s.replace(/<[^>]+>/gi, ' ');
  return s;
}
