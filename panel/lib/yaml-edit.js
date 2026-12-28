// Edits YAML by splicing text, so comments, quotes and layout of everything
// that didn't change stay byte for byte. Each result is parsed again and
// compared with what was intended.
import { parseDocument, isMap, isSeq, isScalar } from '../vendor/yaml.js?v=30992ae211c4';

export const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/// Drops nulls, empty strings and empty collections: to the catalog tool a
/// key with no value and a missing key mean the same.
export function prune(v) {
  if (Array.isArray(v)) return v.map(prune).filter((x) => x !== undefined);
  if (isObj(v)) {
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      const y = prune(x);
      if (y !== undefined && !(typeof y === 'object' && !Object.keys(y).length)) out[k] = y;
    }
    return out;
  }
  return v === null || v === '' || v === undefined ? undefined : v;
}

/// Key order doesn't matter; list order does.
export function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((x, i) => same(x, b[i]));
  }
  if (isObj(a) && isObj(b)) {
    const k = Object.keys(a);
    return k.length === Object.keys(b).length && k.every((x) => x in b && same(a[x], b[x]));
  }
  return false;
}

export const getAt = (v, path) => path.reduce((o, k) => o?.[k], v);

/// Smallest edits that turn [a] into [b] (both pruned first):
/// {op: set | delete | append, path, value}.
export function diff(a, b, path = []) {
  a = prune(a);
  b = prune(b);
  if (same(a, b)) return [];
  if (isObj(a) && isObj(b)) {
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) =>
      k in b ? (k in a ? diff(a[k], b[k], [...path, k]) : [{ op: 'set', path: [...path, k], value: b[k] }])
        : [{ op: 'delete', path: [...path, k] }]);
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length) {
    if (a.length === b.length && a.every(isObj) && b.every(isObj)) {
      return a.flatMap((x, i) => diff(x, b[i], [...path, i]));
    }
    if (b.length > a.length && a.every((x, i) => same(x, b[i]))) {
      return b.slice(a.length).map((value) => ({ op: 'append', path, value }));
    }
  }
  return [{ op: 'set', path, value: b }];
}

const PLAIN = /^[A-Za-z_][\w-]*( [\w-]+)*$/;
const DATE = /^\d{4}-\d\d-\d\d$/;
const WORDS = /^(true|false|null|yes|no|on|off|y|n)$/i;

export function scalar(v, quoted = false) {
  if (v === null || v === undefined) return '~';
  if (typeof v !== 'string') return String(v);
  if (/[\n\r\t\u0000-\u001f\u007f-\u009f\u2028\u2029\ufeff]/.test(v)) return JSON.stringify(v);
  if (!quoted && (DATE.test(v) || (PLAIN.test(v) && !WORDS.test(v)))) return v;
  return `'${v.replace(/'/g, "''")}'`;
}

const flow = (v) =>
  Array.isArray(v) ? `[${v.map(flow).join(', ')}]`
    : isObj(v) ? `{ ${Object.entries(v).map(([k, x]) => `${scalar(k)}: ${flow(x)}`).join(', ')} }`
      : scalar(v);

const leafy = (v) => !isObj(v) && !(Array.isArray(v) && v.some((x) => typeof x === 'object' && x));
// Entries with an id (products, sources) are records: one key per line.
const flowable = (v) => leafy(v) || (isObj(v) && !('id' in v) && Object.values(v).every(leafy));

/// What follows `key:` in a block map whose keys start at column [indent].
function block(v, indent) {
  if (flowable(v)) return ` ${flow(v)}`;
  const pad = ' '.repeat(indent + 2);
  return Array.isArray(v)
    ? v.map((x) => `\n${pad}- ${item(x, indent + 2)}`).join('')
    : Object.entries(v).map(([k, x]) => `\n${pad}${scalar(k)}:${block(x, indent + 2)}`).join('');
}
function item(v, indent) {
  if (flowable(v)) return flow(v);
  const pad = ' '.repeat(indent + 2);
  return Object.entries(v).map(([k, x]) => `${scalar(k)}:${block(x, indent + 2)}`).join(`\n${pad}`);
}

function parse(text) {
  const doc = parseDocument(text);
  if (doc.errors.length) throw new Error(`YAML no válido: ${doc.errors[0].message}`);
  return doc;
}
export const read = (text) => parse(text).toJS();

/// A new file holding the map [v].
export function write(v) {
  const out = `${Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `${scalar(k)}:${block(x, 0)}`).join('\n')}\n`;
  if (!same(prune(read(out)), prune(v))) throw new Error('El archivo no se pudo escribir con seguridad');
  return out;
}

const child = (node, key) =>
  isMap(node) ? node.items.find((p) => (isScalar(p.key) ? p.key.value : p.key) === key)?.value
    : isSeq(node) ? node.items[key] : undefined;

/// Where the last visible character of [node] ends.
function endOf(node) {
  if ((isMap(node) || isSeq(node)) && !node.flow && node.items.length) {
    const last = node.items.at(-1);
    if (isSeq(node)) return endOf(last);
    return last.value?.range && last.value.range[1] > last.value.range[0] ? endOf(last.value) : last.key.range[1] + 1;
  }
  return node.range[1];
}
const column = (text, at) => at - (text.lastIndexOf('\n', at - 1) + 1);
const eol = (text, at) => { const i = text.indexOf('\n', at); return i < 0 ? text.length : i; };

function applyOne(text, { op, path, value }) {
  const root = parse(text).contents;
  const cut = (from, to, s) => text.slice(0, from) + s + text.slice(to);
  // `list: []` becomes a block list with its first entry, and the other way
  // round when the last one goes.
  const list = getAt(root.toJSON(), op === 'append' ? path : path.slice(0, -1));
  if (path.length && Array.isArray(list) && ((op === 'append' && !list.length) || (op === 'delete' && list.length === 1))) {
    return op === 'append' ? applyOne(text, { op: 'set', path, value: [value] }) : applyOne(text, { op: 'set', path: path.slice(0, -1), value: [] });
  }
  let node = root;
  let inFlow = false;
  const walk = op === 'append' ? path : path.slice(0, -1);
  for (const k of walk) {
    inFlow ||= !!node?.flow;
    node = child(node, k);
  }
  if (!node?.range) throw new Error(`No existe ${path.join('.')}`);
  inFlow ||= !!node.flow;

  if (op === 'append') {
    if (inFlow) {
      return node.items.length ? cut(endOf(node.items.at(-1)), endOf(node.items.at(-1)), `, ${flow(value)}`)
        : cut(node.range[0], node.range[1], flow([value]));
    }
    const at = eol(text, endOf(node));
    const col = column(text, node.range[0]);
    return cut(at, at, `\n${' '.repeat(col)}- ${item(value, col)}`);
  }

  const key = path.at(-1);
  if (isSeq(node)) {
    const old = node.items[key];
    if (op === 'delete' && old && !inFlow) {
      const from = text.lastIndexOf('\n', old.range[0] - 1) + 1;
      if (!/^\s*-\s+$/.test(text.slice(from, old.range[0]))) throw new Error(`No se puede quitar ${path.join('.')}`);
      return cut(from, Math.min(eol(text, endOf(old)) + 1, text.length), '');
    }
    if (op !== 'set' || !old) throw new Error(`No se puede editar ${path.join('.')}`);
    return cut(old.range[0], endOf(old), inFlow || flowable(value) ? flow(value) : item(value, column(text, node.range[0])));
  }
  const pair = node.items.find((p) => (isScalar(p.key) ? p.key.value : p.key) === key);

  if (op === 'rename') {
    if (!pair) throw new Error(`No existe ${path.join('.')}`);
    return cut(pair.key.range[0], pair.key.range[1], scalar(value));
  }
  const indent = node.items.length ? column(text, node.items[0].key.range[0]) : 0;

  if (op === 'delete') {
    if (!pair) return text;
    if (inFlow) {
      const rest = node.toJSON();
      delete rest[key];
      return cut(node.range[0], node.range[1], flow(rest));
    }
    if (pair === node.items[0] && text.slice(text.lastIndexOf('\n', pair.key.range[0] - 1) + 1, pair.key.range[0]).trim()) {
      throw new Error(`No se puede quitar ${path.join('.')}`);
    }
    const from = pair.key.range[0] - indent;
    const end = pair.value?.range ? Math.max(endOf(pair.value), pair.key.range[1]) : pair.key.range[1];
    return cut(from, Math.min(eol(text, end) + 1, text.length), '');
  }

  if (!pair) {
    if (inFlow) {
      if (!node.items.length) return cut(node.range[0], node.range[1], flow({ [key]: value }));
      const last = node.items.at(-1);
      const at = last.value?.range ? endOf(last.value) : last.key.range[1];
      return cut(at, at, `, ${scalar(key)}: ${flow(value)}`);
    }
    const at = eol(text, endOf(node));
    return cut(at, at, `\n${' '.repeat(indent)}${scalar(key)}:${block(value, indent)}`);
  }

  const old = pair.value;
  const empty = !old?.range || old.range[0] === old.range[1];
  const colon = text.indexOf(':', pair.key.range[1]) + 1;
  if (empty) return cut(colon, colon, inFlow ? ` ${flow(value)}` : block(value, indent));
  const wasQuoted = isScalar(old) && /^QUOTE/.test(old.type) && typeof value === 'string';
  if (inFlow || (old.flow && (old.items.length || flowable(value)))) return cut(old.range[0], old.range[1], wasQuoted ? scalar(value, true) : flow(value));
  if (isScalar(old) && !/^BLOCK/.test(old.type) && leafy(value) && !Array.isArray(value)) {
    return cut(old.range[0], old.range[1], scalar(value, wasQuoted));
  }
  let end = endOf(old);
  while (/\s/.test(text[end - 1])) end--;
  return cut(colon, end, block(value, indent));
}

/// The same edit on plain data.
export function applyToJs(js, { op, path, value }) {
  const root = clone(js);
  if (op === 'append') {
    getAt(root, path).push(clone(value));
    return root;
  }
  const parent = getAt(root, path.slice(0, -1));
  const key = path.at(-1);
  if (op === 'delete') Array.isArray(parent) ? parent.splice(key, 1) : delete parent[key];
  else if (op === 'rename') { parent[value] = parent[key]; delete parent[key]; } else parent[key] = clone(value);
  return root;
}

/// Applies [ops] to [text]. Throws rather than return a text that doesn't
/// read back as intended.
export function applyOps(text, ops) {
  let js = read(text);
  let out = text;
  for (const op of ops) {
    out = applyOne(out, op);
    js = applyToJs(js, op);
  }
  if (!same(prune(read(out)), prune(js))) throw new Error('El cambio no se pudo escribir con seguridad');
  return out;
}
