// The catalog as cards: reads the YAML files, checks edits with the same
// rules as catalog/tool, and turns drafts into file contents to commit.
import { applyOps, applyToJs, clone, diff, getAt, prune, read, same } from './yaml-edit.js';

export const REVIEWER = 'Alberto Know';
export const FACTS = ['adult_size_cm', 'min_volume_l', 'care_level', 'temperament'];
export const NUMERIC = new Set(['adult_size_cm', 'min_volume_l']);
export const SPECS = ['flow_lph', 'power_w', 'max_volume_l', 'media_volume_l'];
export const DIMS = ['length_cm', 'width_cm', 'height_cm'];
export const PLANT_TRAITS = {
  growth_form: ['stem', 'rhizome', 'rosette', 'bulb', 'floating', 'moss', 'carpet', 'epiphyte'],
  placement: ['foreground', 'midground', 'background', 'surface'],
  light: ['low', 'medium', 'high'],
  co2: ['not_needed', 'recommended', 'required'],
  growth_rate: ['slow', 'medium', 'fast'],
};
export const FREE_LICENCES = ['cc0', 'public_domain', 'cc_by_4.0', 'cc_by_3.0', 'cc_by_2.0', 'cc_by_sa_4.0', 'cc_by_sa_3.0', 'cc_by_sa_2.0'];
export const DOSE_PURPOSES = ['standard', 'new_water', 'maintenance', 'startup', 'treatment'];

const SPECIES = /^catalog\/species\/[^/]+\.yaml$/;
const BRAND = /^catalog\/products\/brands\/[^/]+\.yaml$/;
const SOURCES = { 'catalog/sources.yaml': 'species', 'catalog/products/sources.yaml': 'product' };
export const sourcesFile = (of) => Object.keys(SOURCES).find((f) => SOURCES[f] === of);
export const mediaDir = (t) => (t === 'species' ? 'catalog/media/species/' : 'catalog/products/media/');
export const isCatalogFile = (p) =>
  SPECIES.test(p) || BRAND.test(p) || p in SOURCES || p === 'catalog/parameters.yaml' || p === 'catalog/varieties.yaml';

/// [files]: repo path → text. Cards carry `base`, the data as it is in main.
export function loadCards(files) {
  const cards = [];
  const parameters = [];
  for (const [file, text] of files) {
    if (file === 'catalog/parameters.yaml') {
      parameters.push(...read(text).parameters);
      continue;
    }
    if (SPECIES.test(file)) {
      const base = read(text);
      cards.push({ key: `species:${base.id}`, t: 'species', file, base });
    } else if (BRAND.test(file)) {
      const brand = read(text);
      for (const base of brand.products ?? []) {
        cards.push({ key: `product:${base.id}`, t: 'product', file, base, brand: brand.name, lines: brand.lines ?? [] });
      }
    } else if (file in SOURCES) {
      for (const base of read(text).sources ?? []) cards.push(sourceCard(SOURCES[file], base));
    }
  }
  return { cards, parameters };
}
export const sourceCard = (of, base) => ({ key: `source:${of}:${base.id}`, t: 'source', of, file: sourcesFile(of), base });
export const sourceKey = (card, id) => `source:${card.t === 'species' ? 'species' : 'product'}:${id}`;

/// Every source id a card cites.
export function cited(work) {
  const ids = new Set();
  (function walk(v) {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      if (typeof v.source === 'string') ids.add(v.source);
      Object.values(v).forEach(walk);
    }
  })(work);
  return ids;
}

/// File name catalog/tool expects for a species (expectedSpeciesFile).
export const speciesFile = (name) =>
  `catalog/species/${name.trim().toLowerCase().replaceAll('.', '').replaceAll("'", '').replace(/\s+/g, '_')}.yaml`;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const has = (v) => v !== undefined && v !== null && v !== '';

/// Problems in [work] that would stop the build, as {path, msg}.
/// [ctx]: {source(key) → data | undefined, nameTaken(name, key) → bool,
/// medium(code) → water | air}.
export function check(card, work, ctx) {
  const out = [];
  const bad = (path, msg) => out.push({ path, msg });
  const w = prune(work) ?? {};

  if (card.t === 'source') {
    if (!has(w.title)) bad(['title'], 'Falta el título.');
    if (!has(w.license)) bad(['license'], 'Falta la licencia.');
    if (has(w.url) && !/^https?:\/\/[^\s/]+/.test(w.url)) bad(['url'], 'El enlace debe empezar con https://');
    return out;
  }

  const cites = (path, list) => {
    const seen = new Set();
    if (!list?.length) return bad(path, 'Falta al menos una fuente.');
    for (const s of list) {
      if (!ctx.source(sourceKey(card, s.source))) bad(path, `La fuente "${s.source}" no existe.`);
      else if (seen.has(s.source)) bad(path, 'Una fuente está repetida.');
      seen.add(s.source);
    }
  };
  const title = (s) => ctx.source(sourceKey(card, s.source))?.title ?? s.source;
  const number = (path, v) => {
    if (isNum(v) && v > 0) return true;
    bad(path, isNum(v) ? 'Debe ser mayor que cero.' : 'Escribe solo números.');
    return false;
  };

  for (const p of w.photos ?? []) {
    if (p.license === 'own') {
      if (p.author !== REVIEWER) bad(['photos'], `Una foto propia va a nombre de ${REVIEWER}.`);
    } else if (card.t === 'product') bad(['photos'], 'Las fotos de productos deben ser tuyas.');
    else if (!FREE_LICENCES.includes(p.license)) bad(['photos'], 'Elige la licencia de la foto.');
    else if (!has(p.author) || !/^https?:\/\//.test(p.url ?? '')) bad(['photos'], 'La foto necesita autor y enlace a su página.');
  }

  if (card.t === 'species') {
    const name = w.scientific_name ?? '';
    if (!name.trim()) bad(['scientific_name'], 'Falta el nombre científico.');
    else if (/[/\\]/.test(name)) bad(['scientific_name'], 'El nombre no puede llevar barras.');
    else if (ctx.nameTaken(name, card.key)) bad(['scientific_name'], 'Ya hay otra especie con ese nombre.');
    for (const l of ['es', 'en']) {
      if (w.published && !has(w.names?.[l]?.common?.trim())) bad(['names', l, 'common'], 'Falta el nombre común.');
    }
    if (!w.habitats?.length) bad(['habitats'], 'Elige al menos un hábitat.');
    if (!has(w.taxon_group)) bad(['taxon_group'], 'Elige el grupo.');
    for (const f of FACTS) {
      if (!has(w[f])) continue;
      if (NUMERIC.has(f)) number([f], w[f]);
      cites([f], w.facts?.[f]?.sources);
    }
    for (const [code, r] of Object.entries(w.ranges ?? {})) {
      const path = ['ranges', code];
      const { min, max, ideal_min: a, ideal_max: b } = r;
      if (!has(min) || !has(max)) bad(path, 'Faltan el mínimo y el máximo.');
      else if (![min, max].every(isNum) || [a, b].some((v) => has(v) && !isNum(v))) bad(path, 'Escribe solo números.');
      else if (min > max) bad(path, 'El mínimo es mayor que el máximo.');
      else if ([a, b].some((v) => has(v) && (v < min || v > max)) || (has(a) && has(b) && a > b)) {
        bad(path, 'El rango ideal debe quedar entre el mínimo y el máximo.');
      }
      for (const s of r.sources ?? []) {
        if ([s.min, s.max].some((v) => has(v) && !isNum(v))) bad(path, 'Escribe solo números en lo que dice cada fuente.');
        else if (!has(s.min) && !has(s.max)) bad(path, `Falta lo que dice "${title(s)}".`);
      }
      const medium = ctx.medium(code);
      if (medium === 'water' && !w.habitats?.includes('aquatic')) bad(path, 'Este rango es solo para especies acuáticas.');
      if (medium === 'air' && !w.habitats?.includes('terrestrial')) bad(path, 'Este rango es solo para especies terrestres.');
      cites(path, r.sources);
    }
    for (const [code, t] of Object.entries(w.traits ?? {})) {
      const path = ['traits', code];
      if (!has(t.value)) { bad(path, 'Falta el valor.'); continue; }
      if (code === 'lifespan_years' && !(Number(t.value) > 0)) bad(path, 'Escribe solo el número de años.');
      cites(path, t.sources);
    }
    return out;
  }

  if (!has(w.model)) bad(['model'], 'Falta el nombre del modelo.');
  const states = (path, list, fields, value) => {
    for (const s of list ?? []) {
      if (fields.some((f) => s[f] !== value[f])) {
        bad(path, `"${title(s)}" no dice el mismo valor. Corrige el dato o lo que dice la fuente.`);
      }
    }
  };
  for (const [f, s] of Object.entries(w.specs ?? {})) {
    const path = ['specs', f];
    if (!has(s.value)) { bad(path, 'Falta el valor.'); continue; }
    if (number(path, s.value)) states(path, s.sources, ['value'], s);
    cites(path, s.sources);
  }
  if (w.dimensions) {
    const path = ['dimensions'];
    if (DIMS.some((f) => !has(w.dimensions[f]))) bad(path, 'Hacen falta las tres medidas.');
    else if (DIMS.every((f) => number(path, w.dimensions[f]))) states(path, w.dimensions.sources, DIMS, w.dimensions);
    cites(path, w.dimensions.sources);
  }
  const purposes = new Set();
  (w.doses ?? []).forEach((d, i) => {
    const path = ['doses', i];
    if (purposes.has(d.purpose)) bad(path, 'Ya hay una dosis para ese uso.');
    purposes.add(d.purpose);
    if (!has(d.amount) || !has(d.per_volume_l)) bad(path, 'Faltan la cantidad y los litros.');
    else if (number(path, d.amount) && number(path, d.per_volume_l)) {
      states(path, d.sources, ['amount', 'per_volume_l', ...['interval_days', 'treatment_days'].filter((f) => has(d[f]))], d);
    }
    for (const [f, max] of [['interval_days', 365], ['treatment_days', 60]]) {
      if (has(d[f]) && !(Number.isInteger(d[f]) && d[f] >= 1 && d[f] <= max)) bad(path, `Los días van de 1 a ${max}, sin decimales.`);
    }
    if (d.note && (!has(d.note.es) || !has(d.note.en))) bad(path, 'La nota va en español y en inglés.');
    cites(path, d.sources);
    if (w.supply_category === 'medication') {
      for (const s of d.sources ?? []) {
        const type = ctx.source(sourceKey(card, s.source))?.type;
        if (type && !['manual', 'label'].includes(type)) bad(path, 'La dosis de un medicamento solo puede citar la etiqueta o el manual.');
      }
    }
  });
  return out;
}

/// Leaves out what an emptied field no longer needs, and records the review
/// of what changed.
export function tidy(card, work, today) {
  const w = clone(work);
  if (card.t === 'species') {
    for (const f of FACTS) if (!has(w[f]) && w.facts) delete w.facts[f];
    for (const [k, t] of Object.entries(w.traits ?? {})) if (!has(t.value)) delete w.traits[k];
    for (const [k, r] of Object.entries(w.ranges ?? {})) {
      if (!same(prune(r), prune(card.base.ranges?.[k]))) Object.assign(r, { reviewed_by: REVIEWER, reviewed_at: today });
    }
  }
  if (card.t === 'product') {
    for (const [k, s] of Object.entries(w.specs ?? {})) if (!has(s.value)) delete w.specs[k];
    if (w.dimensions && DIMS.every((f) => !has(w.dimensions[f]))) delete w.dimensions;
    if (!same(prune(w), prune(card.base))) Object.assign(w, { reviewed_by: REVIEWER, reviewed_at: today });
  }
  return w;
}

/// Edits a draft made, on the card's data. A new source has no base.
export const draftOps = (d) => (d.base ? diff(d.base, d.work) : [{ op: 'set', path: [], value: d.work }]);

/// Paths of [ops] whose value in [now] is neither what the draft started
/// from nor what it wants: somebody else changed them.
function conflicts(d, now, ops) {
  return ops.filter(({ op, path, value }) => {
    const i = path.findIndex((k) => typeof k === 'number');
    const p = i < 0 ? path : path.slice(0, i);
    const was = prune(getAt(d.base, p));
    const is = prune(getAt(now, p));
    return !same(was, is) && !(op !== 'append' && i < 0 && same(is, prune(value)));
  });
}

/// [d] on top of [now], the card as it is in main today, or null when both
/// changed the same thing.
export function rebase(d, now) {
  if (!d.base) return now ? null : d;
  if (!now) return null;
  const ops = draftOps(d);
  if (conflicts(d, now, ops).length) return null;
  return { ...d, base: now, work: ops.reduce(applyToJs, clone(now)) };
}

/// The commit for [drafts] ({key, t, file, base, work}) over [files].
/// Returns {texts: Map path → text | null (deleted), dropped: photo paths,
/// clashes: [key]}.
export function buildCommit(files, drafts) {
  const texts = new Map();
  const text = (f) => {
    const t = texts.get(f) ?? files.get(f);
    if (typeof t !== 'string') throw new Error(`No existe ${f}`);
    return t;
  };
  const clashes = [];
  const byKey = new Map(loadCards(files).cards.map((c) => [c.key, c]));
  const before = new Set();
  const after = new Set();

  for (const d of drafts) {
    const card = byKey.get(d.key);
    if (!d.base) {
      if (card) clashes.push(d.key);
      else texts.set(d.file, applyOps(text(d.file), [{ op: 'append', path: ['sources'], value: prune(d.work) }]));
      continue;
    }
    const ops = draftOps(d);
    if (!ops.length) continue;
    if (!card || conflicts(d, card.base, ops).length) {
      clashes.push(d.key);
      continue;
    }
    for (const p of d.base.photos ?? []) before.add(mediaDir(d.t) + p.file);
    let at = [];
    if (d.t !== 'species') {
      const list = d.t === 'product' ? 'products' : 'sources';
      at = [list, read(text(card.file))[list].findIndex((x) => x.id === d.base.id)];
    }
    const next = applyOps(text(card.file), ops.map((o) => ({ ...o, path: [...at, ...o.path] })));
    const renamed = ops.find((o) => o.path[0] === 'scientific_name');
    if (d.t === 'species' && renamed) {
      const target = speciesFile(renamed.value);
      if (target !== card.file) {
        if (files.has(target) || texts.has(target)) { clashes.push(d.key); continue; }
        texts.set(card.file, null);
      }
      texts.set(target, next);
      const v = 'catalog/varieties.yaml';
      if (files.has(v) && read(text(v)).varieties?.[card.base.scientific_name]) {
        texts.set(v, applyOps(text(v), [{ op: 'rename', path: ['varieties', card.base.scientific_name], value: renamed.value }]));
      }
    } else texts.set(card.file, next);
  }

  for (const d of drafts) if (d.t !== 'source') for (const p of d.work.photos ?? []) after.add(mediaDir(d.t) + p.file);
  return { texts, clashes, dropped: [...before].filter((p) => !after.has(p)) };
}
