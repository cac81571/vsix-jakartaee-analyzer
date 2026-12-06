/** Outline-style method display: `name(Type, Type) : Return`. */

export function formatMethodLabel(
  name: string,
  params: string | null | undefined,
  returnType: string | null | undefined,
  constructor: boolean,
): string {
  let label = `${name}(${compactParams(params ?? '')})`;
  if (!constructor && returnType != null && returnType.trim() !== '') {
    label = `${label} : ${shortType(returnType)}`;
  }
  return label;
}

function shortType(type: string): string {
  const t = type.trim();
  if (t.length === 0) {
    return '';
  }
  const space = t.lastIndexOf(' ');
  return space >= 0 ? t.substring(space + 1) : t;
}

function compactParams(params: string): string {
  const p = params.trim();
  if (p.length === 0) {
    return '';
  }
  const bits = p.split(',');
  const parts: string[] = [];
  for (const bit of bits) {
    const part = bit.trim();
    if (part.length === 0) {
      continue;
    }
    const name = splitName(part.replace('...', '[]'));
    parts.push(name == null ? part : shortType(name[0]));
  }
  return parts.join(', ');
}

function splitName(beforeParen: string): [string, string] | null {
  const s = beforeParen.trim();
  if (s.length === 0) {
    return null;
  }
  let nameStart = s.length;
  for (let i = s.length - 1; i >= 0; i--) {
    const c = s.charAt(i);
    if (/\s/.test(c)) {
      nameStart = i + 1;
      break;
    }
    if (i === 0) {
      nameStart = 0;
    }
  }
  const name = s.substring(nameStart).trim();
  let type = nameStart === 0 ? '' : s.substring(0, nameStart).trim();
  type = type.replace(
    /^(?:(?:public|protected|private|static|final|abstract|synchronized|native|default|strictfp|transient|volatile)\s+)+/,
    '',
  );
  if (!/^[A-Za-z_][\w]*(\[\])*$/.test(name)) {
    return null;
  }
  return [type, name.replace(/\[\]/g, '')];
}
