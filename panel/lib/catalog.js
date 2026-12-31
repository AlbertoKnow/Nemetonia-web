// The catalog as cards: reads the YAML files, checks edits with the same
// rules as catalog/tool, and turns drafts into file contents to commit.
import { applyOps, applyToJs, clone, diff, getAt, prune, read, same, write } from './yaml-edit.js?v=7b4819d298b3';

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
  rooting: ['root_feeder', 'rhizome_exposed'],
};
// How an animal lives with others (1.6), same lists as catalog/tool.
export const ANIMAL_TRAITS = {
  lifespan_years: null,
  social: ['group', 'pair', 'harem', 'solitary'],
  group_min: null,
  aggression: ['none', 'conspecifics', 'other_species'],
  eats: ['none', 'small_fish', 'shrimp', 'small_shrimp', 'shrimp_young', 'snails'],
  nips_fins: ['yes', 'no'],
  long_fins: ['yes', 'no'],
  invertebrate_type: ['shrimp', 'snail', 'crayfish'],
};
export const MULTI_TRAITS = new Set(['placement', 'aggression', 'eats']);
export const FREE_LICENCES = ['cc0', 'public_domain', 'cc_by_4.0', 'cc_by_3.0', 'cc_by_2.0', 'cc_by_sa_4.0', 'cc_by_sa_3.0', 'cc_by_sa_2.0'];
export const KINDS = {
  equipment: ['filter_canister', 'filter_hang_on', 'filter_internal', 'filter_sponge', 'heater', 'heater_inline', 'chiller', 'co2', 'air_pump', 'circulation_pump', 'uv_sterilizer', 'uvb_lamp', 'heat_lamp', 'heat_mat', 'mister', 'fogger', 'fan', 'light', 'thermostat', 'timer', 'other'],
  supply: ['food', 'fertilizer', 'water_conditioner', 'test_kit', 'medication', 'substrate', 'live_food', 'spare_part', 'other'],
};
export const UNITS = ['ml', 'g', 'units', 'tests'];
export const TAXA = { animal: ['fish', 'invertebrate', 'amphibian', 'reptile', 'other'], plant: ['aquatic_plant', 'terrestrial_plant', 'moss', 'other'] };
export const DOSE_PURPOSES = ['standard', 'new_water', 'maintenance', 'startup', 'treatment'];

const brandId = (file) => file.split('/').at(-1).replace(/\.yaml$/, '');
export const brandKey = (file) => `brand:${brandId(file)}`;
export const brandFile = (id) => `catalog/products/brands/${id}.yaml`;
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
      cards.push({ key: brandKey(file), t: 'brand', file, base: { id: brandId(file), name: brand.name, website: brand.website, lines: brand.lines ?? [] } });
      for (const base of brand.products ?? []) {
        cards.push({ key: `product:${base.id}`, t: 'product', file, base });
      }
    } else if (file in SOURCES) {
      for (const base of read(text).sources ?? []) cards.push(sourceCard(SOURCES[file], base));
    }
  }
  return { cards, parameters };
}
export const sourceCard = (of, base) => ({ key: `source:${of}:${base.id}`, t: 'source', of, file: sourcesFile(of), base });
export const sourceKey = (card, id) => `source:${card.t === 'species' ? 'species' : 'product'}:${id}`;

// Same folding as searchKey in catalog/tool: what it calls a duplicate.
const FOLD = new Map(Object.entries({ a: 'àáâãäåā', c: 'çćč', e: 'èéêëēė', i: 'ìíîïī', n: 'ñń', o: 'òóôõöøō', u: 'ùúûüū', y: 'ýÿ', s: 'šś', z: 'žźż', l: 'ł', ss: 'ß', ae: 'æ', oe: 'œ' })
  .flatMap(([to, from]) => [...from].map((c) => [c, to])));
export const searchKey = (s) => [...String(s).toLowerCase()].map((c) => FOLD.get(c) ?? c).join('').replace(/[\x00-\x2f\x3a-\x60\x7b-\x7f]/g, '');

/// A file or id name out of [s].
export const slug = (s) => String(s).normalize('NFD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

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
/// medium(code) → water | air, brand(card) → its brand's data | undefined,
/// modelTaken(model, card) → bool, brandTaken(name, key) → bool}.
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

  if (card.t === 'brand') {
    if (!has(w.name?.trim())) bad(['name'], 'Falta el nombre.');
    else if (ctx.brandTaken(w.name, card.key)) bad(['name'], 'Ya hay otra marca con ese nombre.');
    if (has(w.website) && !/^https?:\/\/[^\s/]+/.test(w.website)) bad(['website'], 'El enlace debe empezar con https://');
    if (new Set((w.lines ?? []).map(searchKey)).size < (w.lines ?? []).length) bad(['lines'], 'Una línea está repetida.');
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
      const said = w.facts?.[f]?.sources ?? [];
      if (!NUMERIC.has(f) && said.length && !said.some((s) => s.value === w[f])) bad([f], 'Ninguna de sus fuentes dice este valor. Corrige el dato o agrega una fuente que lo diga.');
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
      if (code === 'group_min' && !(Number.isInteger(Number(t.value)) && Number(t.value) >= 2)) bad(path, 'Escribe un número entero desde 2.');
      if (MULTI_TRAITS.has(code) && /(^|,)\s*none\s*(,|$)/.test(t.value) && t.value.includes(',')) bad(path, '"Ninguno" va solo, sin otras opciones.');
      if (code === 'invertebrate_type' && w.taxon_group !== 'invertebrate') bad(path, 'Este dato es solo para invertebrados.');
      cites(path, t.sources);
    }
    return out;
  }

  const brand = ctx.brand(card);
  if (!has(w.model)) bad(['model'], 'Falta el nombre del modelo.');
  else if (ctx.modelTaken(w.model, card)) bad(['model'], 'Esta marca ya tiene un producto con ese nombre.');
  if (!brand) bad(['line'], 'Su marca ya no existe.');
  else if (has(w.line) && !brand.lines?.some((l) => searchKey(l) === searchKey(w.line))) bad(['line'], `La línea "${w.line}" ya no está en la marca.`);
  const type = w.kind === 'equipment' ? 'equipment_kind' : 'supply_category';
  if (!has(w[type])) bad([type], 'Elige el tipo.');
  if (w.kind === 'supply' && !has(w.unit)) bad(['unit'], 'Elige la unidad.');
  if (w.unit === 'tests' && w.doses?.length) bad(['unit'], 'Un producto que se cuenta en tests no lleva dosis.');
  if (w.package_sizes?.some((x) => !isNum(x) || x <= 0)) bad(['package_sizes'], 'Escribe solo números, separados por espacio.');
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
      if (!same(prune(r), prune(card.base?.ranges?.[k]))) Object.assign(r, { reviewed_by: REVIEWER, reviewed_at: today });
    }
  }
  if (card.t === 'product') {
    for (const [k, s] of Object.entries(w.specs ?? {})) if (!has(s.value)) delete w.specs[k];
    if (w.dimensions && DIMS.every((f) => !has(w.dimensions[f]))) delete w.dimensions;
    if (!same(prune(w), prune(card.base))) Object.assign(w, { reviewed_by: REVIEWER, reviewed_at: today });
  }
  return w;
}

/// A product like [work]: same brand, kind and sources, but no values. What
/// a source says about one model isn't true of the next one.
export function similar(work, id) {
  const keep = ['line', 'model', 'kind', 'equipment_kind', 'supply_category', 'unit', 'habitats', 'water_types'];
  const w = { id, published: true };
  for (const k of keep) if (has(work[k])) w[k] = clone(work[k]);
  const blank = (sources) => (sources ?? []).map(({ source }) => ({ source }));
  for (const [f, s] of Object.entries(work.specs ?? {})) (w.specs ??= {})[f] = { sources: blank(s.sources) };
  if (work.dimensions) w.dimensions = { sources: blank(work.dimensions.sources) };
  return w;
}

/// Edits a draft made, on the card's data. A new card has no base; a draft
/// with `gone` deletes the card.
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
  if (d.gone) return same(prune(d.base), prune(now)) ? { ...d, base: now, work: clone(now) } : null;
  const ops = draftOps(d);
  if (conflicts(d, now, ops).length) return null;
  return { ...d, base: now, work: ops.reduce(applyToJs, clone(now)) };
}

/// The commit for [drafts] ({key, t, file, base, work, gone?}) over [files].
/// Returns {texts: Map path → text | null (deleted), dropped: photo paths,
/// clashes: [key]}.
export function buildCommit(files, drafts) {
  const texts = new Map();
  const exists = (f) => (texts.has(f) ? texts.get(f) !== null : files.has(f));
  const text = (f) => {
    if (!exists(f)) throw new Error(`No existe ${f}`);
    return texts.get(f) ?? files.get(f);
  };
  const varieties = (name, op) => {
    const v = 'catalog/varieties.yaml';
    if (exists(v) && read(text(v)).varieties?.[name]) texts.set(v, applyOps(text(v), [{ ...op, path: ['varieties', name] }]));
  };
  const clashes = [];
  const byKey = new Map(loadCards(files).cards.map((c) => [c.key, c]));
  const before = new Set();
  const after = new Set();
  // A brand is there before its products, and goes after them.
  const rank = (d) => (d.t === 'brand' ? (d.gone ? 3 : 0) : d.gone ? 1 : 2);

  for (const d of [...drafts].sort((a, b) => rank(a) - rank(b))) {
    const card = byKey.get(d.key);
    const list = d.t === 'product' ? 'products' : 'sources';
    if (!d.base) {
      const work = prune(d.work);
      if (card) clashes.push(d.key);
      else if (d.t === 'species' || d.t === 'brand') {
        const file = d.t === 'species' ? speciesFile(work.scientific_name) : d.file;
        if (exists(file)) clashes.push(d.key);
        else texts.set(file, write(d.t === 'species' ? work : { name: work.name, website: work.website, lines: work.lines ?? [], products: [] }));
      } else texts.set(d.file, applyOps(text(d.file), [{ op: 'append', path: [list], value: work }]));
      continue;
    }
    const ops = draftOps(d);
    if (!d.gone && !ops.length) continue;
    if (!card || (d.gone ? !same(prune(d.base), prune(card.base)) : conflicts(d, card.base, ops).length)) {
      clashes.push(d.key);
      continue;
    }
    for (const p of d.base.photos ?? []) before.add(mediaDir(d.t) + p.file);
    let at = [];
    if (d.t === 'product' || d.t === 'source') at = [list, read(text(card.file))[list].findIndex((x) => x.id === d.base.id)];
    if (d.gone) {
      if (at.length) texts.set(card.file, applyOps(text(card.file), [{ op: 'delete', path: at }]));
      else if (d.t === 'brand' && read(text(card.file)).products?.length) clashes.push(d.key);
      else texts.set(card.file, null);
      if (d.t === 'species') varieties(card.base.scientific_name, { op: 'delete' });
      continue;
    }
    const next = applyOps(text(card.file), ops.map((o) => ({ ...o, path: [...at, ...o.path] })));
    const renamed = ops.find((o) => o.path[0] === 'scientific_name');
    if (d.t === 'species' && renamed) {
      const target = speciesFile(renamed.value);
      if (target !== card.file) {
        if (exists(target)) { clashes.push(d.key); continue; }
        texts.set(card.file, null);
      }
      texts.set(target, next);
      varieties(card.base.scientific_name, { op: 'rename', value: renamed.value });
    } else texts.set(card.file, next);
  }

  for (const d of drafts) {
    if (!d.gone && (d.t === 'species' || d.t === 'product')) for (const p of d.work.photos ?? []) after.add(mediaDir(d.t) + p.file);
  }
  return { texts, clashes, dropped: [...before].filter((p) => !after.has(p)) };
}
