// The page: sign-in, list, card editor, review and publication.
import { DIMS, DOSE_PURPOSES, FACTS, FREE_LICENCES, NUMERIC, PLANT_TRAITS, REVIEWER, SPECS, buildCommit, check, cited, draftOps, isCatalogFile, loadCards, mediaDir, rebase, sourceCard, sourceKey, sourcesFile, tidy } from './lib/catalog.js';
import { clone, getAt, prune, same } from './lib/yaml-edit.js';
import { GitHub } from './lib/github.js';
import * as store from './lib/store.js';
import { field, value } from './lib/labels.js';

const REPO = 'AlbertoKnow/Nemetonia';
const BRANCH = 'panel/publish';
const RESULTS = 'panel-result';
const AUTHOR = { name: 'Alberto Know', email: '96358090+AlbertoKnow@users.noreply.github.com' };
const NEW_TOKEN = 'https://github.com/settings/personal-access-tokens/new?name=Panel+Nemetonia&description=Panel+del+cat%C3%A1logo&target_name=AlbertoKnow&expires_in=366&contents=write';
const WAIT_MS = 15 * 60 * 1000;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const local = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode: lasts until the tab closes */ } },
};

let gh;
let head;
let tree = new Map();
let files = new Map();
let parameters = [];
let cards = [];
let byKey = new Map();
const drafts = new Map(); // key → {key, t, of?, file, base, work, clash?}
const urls = new Map(); // media path → object URL
const openRows = new Set();
let tab = 'species';
let cur = null;
let limit = 80;

// ---------- data ----------

const workOf = (c) => drafts.get(c.key)?.work ?? c.base;
const ctx = {
  source: (k) => { const c = byKey.get(k); return c && workOf(c); },
  nameTaken: (n, k) => cards.some((c) => c.t === 'species' && c.key !== k && workOf(c).scientific_name?.trim().toLowerCase() === n.trim().toLowerCase()),
  medium: (code) => parameters.find((p) => p.code === code)?.medium,
};
const nameOf = (c) => { const w = workOf(c); return (c.t === 'species' ? w.names?.es?.common || w.scientific_name : c.t === 'product' ? w.model : w.title) || 'Sin nombre'; };
const subOf = (c) => {
  const w = workOf(c);
  if (c.t === 'species') return w.scientific_name;
  if (c.t === 'product') return `${c.brand} · ${value(w.equipment_kind ?? w.supply_category)}`;
  return `${c.of === 'species' ? 'Especies' : 'Productos'}${w.author ? ` · ${w.author}` : ''}`;
};
const problems = (c) => (drafts.has(c.key) ? check(c, tidy(c, workOf(c), today()), ctx) : []);

async function pool(items, size, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: size }, async () => { while (queue.length) await fn(queue.shift()); }));
}

async function load(status) {
  head = await gh.head('main');
  tree = await gh.tree(head);
  const wanted = [...tree].filter(([p]) => isCatalogFile(p));
  const known = new Set(await store.keys('files'));
  const texts = new Map();
  let done = 0;
  await pool(wanted, 8, async ([path, sha]) => {
    let text = known.has(sha) ? await store.get('files', sha) : undefined;
    if (typeof text !== 'string') {
      text = await (await gh.blob(sha)).text();
      await store.put('files', sha, text);
    }
    texts.set(path, text);
    status?.(`Leyendo el catálogo: ${++done} de ${wanted.length}`);
  });
  const live = new Set(tree.values());
  for (const sha of known) if (!live.has(sha)) await store.del('files', sha);
  files = new Map(wanted.map(([p]) => [p, texts.get(p)]));
  ({ cards, parameters } = loadCards(files));
  byKey = new Map(cards.map((c) => [c.key, c]));
  for (const d of [...drafts.values()]) {
    const card = byKey.get(d.key);
    const next = rebase(d, card?.base);
    if (next) {
      if (next.base && !draftOps(next).length) await drop(d.key);
      else await save({ ...next, clash: false });
    } else await save({ ...d, clash: true });
    if (!card) addCard(d);
  }
  cards.sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'es'));
  if (cur) cur = byKey.get(cur.key) ?? null;
}
function addCard(d) {
  const c = d.t === 'source' ? sourceCard(d.of, d.work) : { key: d.key, t: d.t, file: d.file, base: d.base, brand: '', lines: [] };
  cards.push(c);
  byKey.set(c.key, c);
  return c;
}

async function save(d) {
  drafts.set(d.key, d);
  counter();
  try {
    await store.put('drafts', d.key, d);
  } catch {
    $('n').textContent = 'Este navegador no deja guardar borradores. Publica antes de cerrar la página.';
  }
}
async function drop(key) {
  const d = drafts.get(key);
  drafts.delete(key);
  counter();
  await store.del('drafts', key);
  for (const p of d?.work.photos ?? []) {
    const path = mediaDir(d.t) + p.file;
    if (!tree.has(path)) await store.del('photos', path);
  }
}

function edit(card, fn) {
  const d = drafts.get(card.key) ?? { key: card.key, t: card.t, of: card.of, file: card.file, base: card.base, work: clone(card.base) };
  fn(d.work);
  if (d.base && !draftOps(d).length) drop(card.key);
  else save(d);
}
const setAt = (root, path, v) => {
  let o = root;
  path.slice(0, -1).forEach((k, i) => { o = o[k] ??= typeof path[i + 1] === 'number' ? [] : {}; });
  if (v === undefined) delete o[path.at(-1)];
  else o[path.at(-1)] = v;
};

// ---------- photos ----------

async function photoUrl(path) {
  if (urls.has(path)) return urls.get(path);
  let blob = await store.get('photos', path);
  if (!blob && tree.has(path)) {
    const sha = tree.get(path);
    blob = await store.get('files', sha);
    if (!blob) {
      blob = await gh.blob(sha);
      await store.put('files', sha, blob);
    }
  }
  if (!blob) return null;
  const type = path.endsWith('.png') ? 'image/png' : path.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
  urls.set(path, URL.createObjectURL(new Blob([blob], { type })));
  return urls.get(path);
}
// Photos load as they come into view: the list can hold hundreds.
const seen = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target: img } of entries) {
    if (!isIntersecting) continue;
    seen.unobserve(img);
    photoUrl(img.dataset.photo).then((u) => { if (u) img.src = u; }).catch(() => { img.alt = 'No se pudo cargar la foto'; });
  }
});
function fillPhotos() {
  seen.disconnect();
  document.querySelectorAll('img[data-photo]:not([src])').forEach((img) => seen.observe(img));
}
async function addPhotos(list) {
  const card = cur;
  for (const f of list) {
    let blob;
    try {
      const bmp = await createImageBitmap(f);
      const k = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k);
      c.height = Math.round(bmp.height * k);
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(bmp, 0, 0, c.width, c.height);
      blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.86));
      if (!blob) throw new Error();
    } catch {
      say('No se pudo abrir la foto', `Este navegador no puede leer "${f.name}". Prueba con una imagen JPG o PNG.`);
      continue;
    }
    const w = workOf(card);
    const slug = (w.scientific_name ?? `${card.brand} ${w.model}`).normalize('NFD').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const file = `${slug}_${crypto.randomUUID().slice(0, 8)}.jpg`;
    await store.put('photos', mediaDir(card.t) + file, blob);
    edit(card, (x) => { (x.photos ??= []).push({ file, author: REVIEWER, license: 'own' }); });
  }
  pane(true);
  drawList();
}

// ---------- list ----------

const FILTERS = {
  species: [['', 'Todas'], ['nophoto', 'Sin foto'], ['nodesc', 'Sin descripción'], ['changed', 'Con cambios'], ['off', 'Ocultas']],
  product: [['', 'Todos'], ['nophoto', 'Sin foto'], ['changed', 'Con cambios'], ['off', 'Ocultos']],
  source: [['', 'Todas'], ['species', 'De especies'], ['product', 'De productos'], ['changed', 'Con cambios']],
};
const plain = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const LEAF = '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19C5 9 11 5 20 4c0 9-4 15-13 14M5 21c1-5 4-9 9-11"/></svg>';
const BOX = '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9"/></svg>';

function counter() {
  const n = drafts.size;
  $('review').textContent = n ? `Revisar y publicar (${n})` : 'Sin cambios';
  $('review').disabled = !n;
}
function matches(c, q, f) {
  const w = workOf(c);
  if (q && !plain(`${nameOf(c)} ${subOf(c)} ${w.names?.en?.common ?? ''} ${(w.names?.es?.other ?? w.aliases ?? []).join(' ')}`).includes(q)) return false;
  switch (f) {
    case 'nophoto': return !w.photos?.length;
    case 'nodesc': return !w.names?.es?.description;
    case 'changed': return drafts.has(c.key);
    case 'off': return !w.published;
    case 'species': case 'product': return c.of === f;
    default: return true;
  }
}
function drawList() {
  const q = plain($('q').value.trim());
  const found = cards.filter((c) => c.t === tab && matches(c, q, $('f').value));
  $('n').textContent = found.length === 1 ? '1 resultado' : `${found.length} resultados`;
  $('list').innerHTML = found.slice(0, limit).map((c) => {
    const w = workOf(c);
    const p = w.photos?.[0];
    const state = drafts.has(c.key) ? (problems(c).length || drafts.get(c.key).clash ? 'Por corregir' : 'Editado') : c.t !== 'source' && !w.published ? 'Oculto' : '';
    return `<button class="row" data-key="${esc(c.key)}" aria-current="${c === cur}"><span class="pic">${p ? `<img alt="" data-photo="${esc(mediaDir(c.t) + p.file)}">` : c.t === 'species' ? LEAF : BOX}</span><span><b>${esc(nameOf(c))}</b><small>${esc(subOf(c))}</small></span><i>${state}</i></button>`;
  }).join('') + (found.length > limit ? '<button class="link more" id="more">Mostrar más</button>' : '');
  fillPhotos();
}
function setTab(t) {
  tab = t;
  limit = 80;
  document.querySelectorAll('#tabs button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.t === t));
  $('f').innerHTML = FILTERS[t].map(([a, b]) => `<option value="${a}">${b}</option>`).join('');
  $('q').value = '';
}

// ---------- card editor ----------

const P = (path) => esc(JSON.stringify(path));
const idOf = (path) => `i-${path.join('-')}`;
const show = (v, kind) => (Array.isArray(v) ? v.join(kind === 'nums' ? ' ' : ', ') : v ?? '');

function input(path, { label, kind = 'text', options, long, hint } = {}) {
  const v = getAt(workOf(cur), path);
  const at = `id="${esc(idOf(path))}" data-p="${P(path)}" data-kind="${kind}"`;
  let c;
  if (options) {
    const all = v && !options.includes(v) ? [v, ...options] : options;
    c = `<select ${at}><option value="">Sin dato</option>${all.map((o) => `<option value="${esc(o)}"${o === v ? ' selected' : ''}>${esc(value(o))}</option>`).join('')}</select>`;
  } else if (long) c = `<textarea ${at} placeholder="${esc(hint)}">${esc(show(v))}</textarea>`;
  else c = `<input ${at}${kind === 'num' ? ' inputmode="decimal"' : ''} value="${esc(show(v, kind))}" placeholder="${esc(hint)}" autocomplete="off">`;
  return `<label>${esc(label ?? field(path.at(-1)))}${c}</label>`;
}
function checks(path, options, split) {
  const v = getAt(workOf(cur), path);
  const on = split ? String(v ?? '').split(',').map((x) => x.trim()) : v ?? [];
  const name = split ? path.at(-2) : path.at(-1);
  return `<fieldset class="checks"><legend>${field(name)}</legend>${options.map((o) => `<label class="sw"><input type="checkbox" data-many="${P(path)}" data-split="${split ? 1 : ''}" value="${esc(o)}"${on.includes(o) ? ' checked' : ''}>${esc(value(o))}</label>`).join('')}</fieldset>`;
}
const toggle = (key, label) => `<label class="sw"><input type="checkbox" data-bool="${key}"${workOf(cur)[key] ? ' checked' : ''}>${label}</label>`;
const warnAt = (path) => `<p class="warn" data-warn="${P(path)}"></p>`;

const says = (s, fields) => {
  const parts = fields.filter((f) => s[f] !== undefined && s[f] !== null && s[f] !== '');
  if (!parts.length) return 'Falta lo que dice';
  if (fields[0] === 'min') return `Dice: ${s.min ?? '?'} a ${s.max ?? '?'}`;
  if (fields.length === 1) return `Dice: ${value(s.value)}`;
  return `Dice: ${parts.map((f) => `${field(f).toLowerCase()} ${s[f]}`).join(', ')}`;
};
/// Sources at [path]; [fields] is what each one states.
function sources(path, fields, kind = 'num') {
  const list = getAt(workOf(cur), path) ?? [];
  return list.map((s, i) => {
    const at = [...path, i];
    const src = ctx.source(sourceKey(cur, s.source));
    const key = JSON.stringify([cur.key, ...at]);
    return `<details class="src" data-row="${esc(key)}"${openRows.has(key) ? ' open' : ''}><summary>${esc(src?.title ?? s.source)}<br><span data-says="${P(at)}" data-fields="${esc(fields.join())}">${esc(says(s, fields))}${s.note ? ` · ${esc(s.note)}` : ''}</span></summary>
      <div class="stack"><div class="${fields.length > 1 ? 'two' : ''}">${fields.map((f) => input([...at, f], { kind, label: fields.length > 1 ? field(f) : 'Qué dice' })).join('')}</div>${input([...at, 'note'], { label: 'Nota: dónde o cómo lo dice' })}
      <div class="links">${/^https?:\/\//.test(src?.url ?? '') ? `<a href="${esc(src.url)}" target="_blank" rel="noopener noreferrer">Abrir la fuente</a>` : ''}<button class="link" data-go="${esc(sourceKey(cur, s.source))}">Ver ficha de la fuente</button><button class="link" data-cut="${P(path)}" data-i="${i}">Quitar de este dato</button></div></div></details>`;
  }).join('') + `<div><button class="link" data-cite="${P(path)}">Agregar fuente</button></div>`;
}

function photosHtml(w) {
  const dir = mediaDir(cur.t);
  return `<section><h3>Fotos</h3><div class="photos">${(w.photos ?? []).map((p, i) => `<div class="photo"><img alt="Foto ${i + 1} de ${esc(nameOf(cur))}" data-photo="${esc(dir + p.file)}">
    ${cur.t === 'species' ? `<select data-lic="${i}" aria-label="Origen de la foto">${['own', ...FREE_LICENCES].map((l) => `<option value="${l}"${p.license === l ? ' selected' : ''}>${value(l)}</option>`).join('')}</select>` : ''}
    ${p.license === 'own' ? '' : `${input(['photos', i, 'author'])}${input(['photos', i, 'url'], { label: 'Enlace a la página de la foto' })}`}
    <div>${i ? `<button class="link" data-first="${i}">Poner primera</button>` : ''}<button class="link" data-cut="${P(['photos'])}" data-i="${i}">Quitar</button></div></div>`).join('')}
    <label class="drop"><span>Arrastra una foto aquí o toca para elegirla</span><input type="file" id="file" accept="image/*" multiple></label></div>${warnAt(['photos'])}</section>`;
}

function speciesHtml(w) {
  const plant = w.kind === 'plant';
  const facts = FACTS.filter((f) => !plant || f === 'care_level' || w[f] != null);
  const free = parameters.filter((p) => !(p.code in (w.ranges ?? {})) && w.habitats?.includes(p.medium === 'air' ? 'terrestrial' : 'aquatic'));
  const lists = { care_level: ['easy', 'moderate', 'advanced'], temperament: ['peaceful', 'semi_aggressive', 'aggressive'] };
  return `<section><h3>Nombres y descripción</h3>${input(['scientific_name'])}${warnAt(['scientific_name'])}<div class="two gap">${['es', 'en'].map((l) => `<div class="stack"><h4>${field(l)}</h4>${input(['names', l, 'common'])}${warnAt(['names', l, 'common'])}${input(['names', l, 'other'], { kind: 'csv' })}${input(['names', l, 'description'], { long: true, hint: 'Aún no tiene descripción' })}</div>`).join('')}</div></section>
  <section><h3>Clasificación</h3><div class="stack">${input(['taxon_group'], { options: ['fish', 'invertebrate', 'amphibian', 'reptile', 'aquatic_plant', 'terrestrial_plant', 'moss', 'other'] })}${warnAt(['taxon_group'])}${checks(['habitats'], ['aquatic', 'terrestrial'])}${warnAt(['habitats'])}${checks(['water_types'], ['freshwater', 'brackish', 'saltwater'])}</div></section>
  <section><h3>Datos y sus fuentes</h3>${facts.map((f) => `<div class="val">${input([f], NUMERIC.has(f) ? { kind: 'num' } : { options: lists[f] })}${warnAt([f])}${sources(['facts', f, 'sources'], ['value'], 'text')}</div>`).join('')}
  ${(plant ? Object.keys(PLANT_TRAITS) : ['lifespan_years']).map((t) => `<div class="val">${t === 'placement' ? checks(['traits', t, 'value'], PLANT_TRAITS[t], true) : input(['traits', t, 'value'], { label: field(t), options: PLANT_TRAITS[t] })}${warnAt(['traits', t])}${sources(['traits', t, 'sources'], ['value'], 'text')}</div>`).join('')}</section>
  <section><h3>Rangos y sus fuentes</h3>${Object.keys(w.ranges ?? {}).map((k) => `<div class="val"><header><h4>${field(k)}</h4><button class="link" data-drop="${P(['ranges', k])}">Quitar rango</button></header><div class="four">${['min', 'max', 'ideal_min', 'ideal_max'].map((x) => input(['ranges', k, x], { kind: 'num' })).join('')}</div>${input(['ranges', k, 'rationale'], { label: 'Cómo se eligió (se lee en la app)' })}${warnAt(['ranges', k])}${sources(['ranges', k, 'sources'], ['min', 'max'])}</div>`).join('')}
  ${free.length ? `<label>Agregar un rango<select id="add-range"><option value="">Elige cuál</option>${free.map((p) => `<option value="${p.code}">${field(p.code)}</option>`).join('')}</select></label>` : ''}</section>`;
}

function productHtml(w) {
  const equipment = w.kind === 'equipment';
  return `<section><h3>Nombre</h3><div class="two">${input(['model'])}${input(['line'], { options: cur.lines })}${input(['aliases'], { kind: 'csv' })}${equipment ? '' : input(['package_sizes'], { kind: 'nums', label: `${field('package_sizes')} (${w.unit})` })}</div>${warnAt(['model'])}${toggle('discontinued', 'Ya no se fabrica')}</section>
  <section><h3>Datos y sus fuentes</h3>${equipment ? SPECS.map((f) => `<div class="val">${input(['specs', f, 'value'], { kind: 'num', label: field(f) })}${warnAt(['specs', f])}${sources(['specs', f, 'sources'], ['value'])}</div>`).join('') : ''}
  <div class="val"><h4>Medidas</h4><div class="four">${DIMS.map((f) => input(['dimensions', f], { kind: 'num' })).join('')}</div>${warnAt(['dimensions'])}${sources(['dimensions', 'sources'], DIMS)}</div></section>
  ${equipment ? '' : `<section><h3>Dosis oficiales</h3>${(w.doses ?? []).map((d, i) => `<div class="val"><header><h4>${esc(value(d.purpose) ?? 'Dosis')}</h4><button class="link" data-cut="${P(['doses'])}" data-i="${i}">Quitar dosis</button></header><div class="two">${input(['doses', i, 'purpose'], { options: DOSE_PURPOSES })}${input(['doses', i, 'amount'], { kind: 'num', label: `Cantidad (${w.unit})` })}${input(['doses', i, 'per_volume_l'], { kind: 'num' })}${input(['doses', i, 'interval_days'], { kind: 'num' })}${input(['doses', i, 'treatment_days'], { kind: 'num' })}</div><div class="two">${input(['doses', i, 'note', 'es'], { label: 'Nota en español' })}${input(['doses', i, 'note', 'en'], { label: 'Nota en inglés' })}</div>${warnAt(['doses', i])}${sources(['doses', i, 'sources'], ['amount', 'per_volume_l', 'interval_days', 'treatment_days'])}</div>`).join('')}
    ${w.unit === 'tests' ? '' : '<button class="link" id="add-dose">Agregar una dosis</button>'}</section>
  <section>${checks(['warnings'], ['toxic_to_invertebrates', 'harms_plants', 'remove_carbon', 'turn_off_uv', 'increase_aeration', 'scaleless_fish_caution'])}</section>`}`;
}

const TYPES = { species: ['website', 'book', 'paper', 'database'], product: ['website', 'manual', 'label', 'datasheet'] };
function sourceHtml(w) {
  const used = cards.filter((c) => c.t === cur.of && cited(workOf(c)).has(w.id));
  return `<section class="stack"><div class="two">${input(['title'])}${input(['author'])}${input(['url'])}${input(['type'], { options: TYPES[cur.of] })}</div>${input(['license'])}${warnAt(['title'])}${warnAt(['url'])}${warnAt(['license'])}${/^https?:\/\//.test(w.url ?? '') ? `<p><a href="${esc(w.url)}" target="_blank" rel="noopener noreferrer">Abrir la fuente</a></p>` : ''}</section>
  <section><h3>${used.length === 1 ? 'La usa 1 ficha' : `La usan ${used.length} fichas`}</h3>${used.slice(0, 60).map((c) => `<button class="link" data-go="${esc(c.key)}">${esc(nameOf(c))}</button>`).join(' ')}${used.length > 60 ? `<p class="muted">y ${used.length - 60} más</p>` : ''}</section>`;
}

function pane(keep) {
  const el = $('pane');
  const y = el.scrollTop;
  if (!cur) { el.innerHTML = '<p class="muted">Elige una ficha de la lista.</p>'; return; }
  const w = workOf(cur);
  const d = drafts.get(cur.key);
  el.innerHTML = `<button class="link back" id="back">Volver a la lista</button>
    <div class="head"><div><h2 id="name"></h2><p id="sub"></p></div>${cur.t === 'source' ? '' : toggle('published', 'Visible en la app')}</div>
    ${d?.clash ? '<div class="warn gap">Esta ficha también cambió fuera del panel. <button class="link" data-keep="1">Quedarme con lo mío</button><button class="link" data-undo="1">Usar la otra versión</button></div>' : ''}
    <div id="undo" class="gap"><button class="link" data-undo="1">Deshacer los cambios de esta ficha</button></div>
    ${cur.t === 'source' ? sourceHtml(w) : photosHtml(w) + (cur.t === 'species' ? speciesHtml(w) : productHtml(w))}`;
  refresh();
  el.scrollTop = keep ? y : 0;
  fillPhotos();
}
/// Updates what depends on the values without redrawing the fields, so the
/// focus and a click that caused the change are never lost.
function refresh() {
  $('name').textContent = nameOf(cur);
  $('sub').textContent = subOf(cur);
  $('undo').hidden = !drafts.has(cur.key);
  const errs = problems(cur);
  document.querySelectorAll('[data-warn]').forEach((el) => {
    const path = JSON.parse(el.dataset.warn);
    el.textContent = [...new Set(errs.filter((e) => same(e.path, path)).map((e) => e.msg))].join(' ');
  });
  document.querySelectorAll('[data-says]').forEach((el) => {
    const s = getAt(workOf(cur), JSON.parse(el.dataset.says));
    if (s) el.textContent = says(s, el.dataset.fields.split(',')) + (s.note ? ` · ${s.note}` : '');
  });
}
function openCard(key) {
  const c = byKey.get(key);
  if (!c) return;
  cur = c;
  if (c.t !== tab) setTab(c.t);
  pane();
  drawList();
  $('wrap').classList.add('open');
}

function parseValue(text, kind) {
  const t = text.trim();
  if (!t) return undefined;
  if (kind === 'csv') return t.split(',').map((x) => x.trim()).filter(Boolean);
  const num = (x) => { const n = Number(x.replace(',', '.')); return Number.isFinite(n) ? n : x; };
  if (kind === 'nums') return t.split(/[\s;]+/).map(num);
  return kind === 'num' ? num(t) : t;
}

$('pane').addEventListener('change', (e) => {
  const t = e.target;
  const d = t.dataset;
  if (t.id === 'file') { addPhotos([...t.files]); return; }
  if (t.id === 'add-range') { edit(cur, (w) => { (w.ranges ??= {})[t.value] = { sources: [] }; }); pane(true); return; }
  if (d.p) {
    const path = JSON.parse(d.p);
    edit(cur, (w) => {
      setAt(w, path, parseValue(t.value, d.kind));
      if (path[0] === 'doses' && path[2] === 'note' && !w.doses[path[1]].note.es && !w.doses[path[1]].note.en) delete w.doses[path[1]].note;
    });
  } else if (d.many) {
    const path = JSON.parse(d.many);
    const on = [...$('pane').querySelectorAll('[data-many]')].filter((x) => x.dataset.many === d.many && x.checked).map((x) => x.value);
    edit(cur, (w) => setAt(w, path, d.split ? on.join(',') || undefined : on));
  } else if (d.bool) edit(cur, (w) => { w[d.bool] = t.checked; });
  else if (d.lic) {
    edit(cur, (w) => {
      const p = w.photos[d.lic];
      p.license = t.value;
      if (t.value === 'own') { p.author = REVIEWER; delete p.url; } else if (p.author === REVIEWER) p.author = '';
    });
    pane(true);
  }
  refresh();
  drawList();
});
$('pane').addEventListener('toggle', (e) => {
  const k = e.target.dataset?.row;
  if (k) e.target.open ? openRows.add(k) : openRows.delete(k);
}, true);
$('pane').addEventListener('click', async (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  const d = t.dataset;
  if (t.id === 'back') { $('wrap').classList.remove('open'); return; }
  if (d.go) { openCard(d.go); return; }
  if (d.cite) { pickSource(JSON.parse(d.cite)); return; }
  if (d.undo) {
    const isNew = !drafts.get(cur.key)?.base;
    await drop(cur.key);
    if (isNew) { cards = cards.filter((c) => c !== cur); byKey.delete(cur.key); cur = null; $('wrap').classList.remove('open'); }
  } else if (d.keep) await save({ ...drafts.get(cur.key), base: cur.base, clash: false });
  else if (d.cut) edit(cur, (w) => getAt(w, JSON.parse(d.cut)).splice(Number(d.i), 1));
  else if (d.first) edit(cur, (w) => w.photos.unshift(...w.photos.splice(Number(d.first), 1)));
  else if (d.drop) edit(cur, (w) => setAt(w, JSON.parse(d.drop), undefined));
  else if (t.id === 'add-dose') edit(cur, (w) => { (w.doses ??= []).push({ purpose: DOSE_PURPOSES.find((p) => !w.doses?.some((x) => x.purpose === p)) ?? 'standard', sources: [] }); });
  else return;
  if (d.cut) openRows.clear();
  pane(true);
  drawList();
});
$('pane').addEventListener('dragover', (e) => e.preventDefault());
$('pane').addEventListener('drop', (e) => {
  e.preventDefault();
  if (cur && cur.t !== 'source' && e.dataTransfer.files.length) addPhotos([...e.dataTransfer.files]);
});

// ---------- dialogs ----------

const dlg = $('dlg');
let actions = {};
let locked = false;
function dialog(html, on = {}) {
  dlg.innerHTML = html;
  actions = on;
  if (!dlg.open) dlg.showModal();
}
const close = () => { locked = false; dlg.close(); };
const say = (title, text) => dialog(`<h3>${esc(title)}</h3><p>${esc(text)}</p><div class="end"><button class="main" data-do="close">Entendido</button></div>`);
dlg.addEventListener('cancel', (e) => { if (locked) e.preventDefault(); });
dlg.addEventListener('click', (e) => {
  const b = e.target.closest('[data-do]');
  if (!b) return;
  if (b.dataset.do === 'close') close();
  else actions[b.dataset.do]?.(b.dataset);
});

function pickSource(path) {
  const of = cur.t;
  const cite = (id) => {
    edit(cur, (w) => {
      const l = getAt(w, path) ?? [];
      openRows.add(JSON.stringify([cur.key, ...path, l.length]));
      setAt(w, path, [...l, { source: id }]);
    });
    close();
    pane(true);
    drawList();
  };
  const all = cards.filter((c) => c.t === 'source' && c.of === of);
  dialog(`<h3>Agregar fuente</h3><label>Buscar entre las que ya existen<input id="s-q" type="search" autocomplete="off"></label><div class="pick" id="s-list"></div><div class="end"><button data-do="close">Cancelar</button><button data-do="fresh">Crear una nueva</button></div>`, {
    pick: ({ id }) => cite(id),
    fresh: () => dialog(`<h3>Fuente nueva</h3><div class="stack"><label>Título<input id="s-title"></label><label>Enlace<input id="s-url" inputmode="url" placeholder="https://"></label><label>Autor o empresa<input id="s-author"></label><label>Tipo<select id="s-type">${TYPES[of].map((t) => `<option value="${t}">${value(t)}</option>`).join('')}</select></label><label>Licencia<input id="s-license" value="All rights reserved; values cited with attribution, no text copied"></label></div><p class="warn gap" id="s-err"></p><div class="end"><button data-do="close">Cancelar</button><button class="main" data-do="create">Crear y agregar</button></div>`, {
      create: async () => {
        const v = (k) => $(`s-${k}`).value.trim();
        const slug = plain(v('title')).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 48) || 'fuente';
        let id = slug;
        for (let i = 2; byKey.has(`source:${of}:${id}`); i++) id = `${slug}_${i}`;
        const work = prune({ id, type: v('type'), title: v('title'), author: v('author'), url: v('url'), license: v('license'), accessed_at: today() });
        const d = { key: `source:${of}:${id}`, t: 'source', of, file: sourcesFile(of), base: null, work };
        const errs = check({ t: 'source' }, work, ctx);
        if (errs.length) { $('s-err').textContent = errs.map((x) => x.msg).join(' '); return; }
        await save(d);
        addCard(d);
        cite(id);
      },
    }),
  });
  const draw = () => {
    const q = plain($('s-q').value.trim());
    $('s-list').innerHTML = all.filter((c) => plain(`${nameOf(c)} ${workOf(c).author ?? ''} ${workOf(c).url ?? ''}`).includes(q)).slice(0, 60)
      .map((c) => `<button data-do="pick" data-id="${esc(workOf(c).id)}">${esc(nameOf(c))}<br><span class="muted">${esc(workOf(c).author ?? workOf(c).url)}</span></button>`).join('') || '<p class="muted">Ninguna coincide.</p>';
  };
  $('s-q').oninput = draw;
  draw();
}

const brief = (v) => (Array.isArray(v) ? (v.some((x) => typeof x === 'object') ? `${v.length}` : v.map(value).join(', '))
  : v === true ? 'sí' : v === false ? 'no' : v === undefined || v === null || v === '' ? 'vacío' : typeof v === 'object' ? 'completo' : value(v));
const pathName = (p) => p.filter((k) => typeof k !== 'number' && !['facts', 'ranges', 'traits', 'specs', 'names'].includes(k)).map(field).join(', ');
function changesOf(d) {
  if (!d.base) return ['<div><ins>Fuente nueva</ins></div>'];
  const card = byKey.get(d.key);
  return draftOps({ ...d, work: tidy(card, d.work, today()) }).filter((o) => !/^reviewed_/.test(o.path.at(-1))).map((o) => {
    const was = getAt(d.base, o.path);
    if (o.op === 'append') return `<div><ins>${esc(pathName(o.path))}: se agrega 1</ins></div>`;
    return `<div><span>${esc(pathName(o.path))}: <del>${esc(brief(was))}</del> <ins>${esc(brief(o.op === 'delete' ? undefined : o.value))}</ins></span></div>`;
  });
}

function review(note = '') {
  let blocked = 0;
  const html = [...drafts.values()].map((d) => {
    const c = byKey.get(d.key);
    const errs = [...new Set(problems(c).map((e) => `${pathName(e.path)}: ${e.msg}`))];
    if (d.clash) errs.push('Cambió también fuera del panel. Ábrela para elegir con qué versión quedarte.');
    if (errs.length) blocked++;
    return `<div class="ch"><div><b>${esc(nameOf(c))}</b><button class="link" data-do="open" data-key="${esc(d.key)}">Abrir</button></div>${changesOf(d).join('')}${errs.map((m) => `<p class="warn">${esc(m)}</p>`).join('')}</div>`;
  }).join('');
  dialog(`<h3>Cambios por publicar</h3>${note}${html}<div class="end"><button data-do="close">Seguir editando</button><button class="main" data-do="publish"${blocked ? ' disabled' : ''}>Publicar en la app</button></div>${blocked ? '<p class="muted gap">Corrige lo marcado para poder publicar.</p>' : ''}`, {
    open: ({ key }) => { close(); openCard(key); },
    publish,
  });
}

// ---------- publication ----------

const progress = (text) => { locked = true; dialog(`<h3>Publicando</h3><p role="status">${esc(text)}</p><div class="busy"></div><p class="muted gap">Suele tardar unos minutos. Puedes cerrar la página: al volver verás el resultado.</p>`); };
const base64 = (blob) => new Promise((ok, fail) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1));
  r.onerror = () => fail(r.error);
  r.readAsDataURL(blob);
});

async function publish() {
  progress('Guardando tus cambios');
  try {
    if ((await gh.head('main')) !== head) {
      await load();
      pane(true);
      drawList();
      if ([...drafts.values()].some((d) => d.clash || problems(byKey.get(d.key)).length)) {
        locked = false;
        review('<p class="warn">El catálogo cambió fuera del panel. Revisa las fichas marcadas.</p>');
        return;
      }
      if (!drafts.size) { locked = false; say('Nada por publicar', 'Tus cambios ya estaban en el catálogo.'); return; }
    }
    const list = [...drafts.values()].map((d) => ({ ...d, work: d.base ? tidy(byKey.get(d.key), d.work, today()) : d.work }));
    const { texts, clashes, dropped } = buildCommit(files, list);
    if (clashes.length) throw new Error('Una ficha cambió fuera del panel. Recarga la página.');
    const entries = [...texts].map(([path, text]) => (text === null ? { path } : { path, text }));
    for (const d of list) {
      if (d.t === 'source') continue;
      for (const p of d.work.photos ?? []) {
        const path = mediaDir(d.t) + p.file;
        if (tree.has(path)) continue;
        const blob = await store.get('photos', path);
        if (!blob) throw new Error(`Falta la foto de ${nameOf(byKey.get(d.key))}. Quítala y vuelve a subirla.`);
        entries.push({ path, base64: await base64(blob) });
      }
    }
    for (const path of dropped) if (tree.has(path)) entries.push({ path });
    const names = list.map((d) => nameOf(byKey.get(d.key)));
    const message = `catalog: panel edits to ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`;
    await send(entries, message, list.map((d) => d.key));
  } catch (e) {
    failed(e);
  }
}
async function send(entries, message, keys) {
  const sha = await gh.commit({ parent: head, entries, message, author: AUTHOR, branch: BRANCH });
  const pending = { sha, keys, at: Date.now() };
  local.set('panel-pending', JSON.stringify(pending));
  await wait(pending);
}
function failed(e) {
  locked = false;
  say('No se pudo publicar', `${e.message} Tus cambios siguen guardados en este navegador.`);
}

async function wait(pending) {
  progress('Revisando los datos y armando el catálogo');
  let pause = 5000;
  while (Date.now() - pending.at < WAIT_MS) {
    let r = null;
    try { r = await gh.result(RESULTS); } catch (e) { if (e.status === 401) throw e; }
    if (r?.request === pending.sha) { await outcome(r, pending); return; }
    await new Promise((ok) => setTimeout(ok, pause));
    pause = Math.min(pause + 1000, 15000);
  }
  local.set('panel-pending', null);
  locked = false;
  dialog(`<h3>Sin respuesta</h3><p>La publicación no contestó en 15 minutos. Tus cambios siguen guardados en este navegador.</p><div class="end"><a href="https://github.com/${REPO}/actions/workflows/panel-publish.yml" target="_blank" rel="noopener noreferrer">Ver qué pasó en GitHub</a><button class="main" data-do="close">Cerrar</button></div>`);
}

const issueText = (line) => {
  const m = /^(products\/)?([^ ]+\.yaml)(?: › (\S+))?: (.*)$/.exec(line);
  if (!m) return line;
  const file = `catalog/${m[1] ?? ''}${m[2]}`;
  const i = /^products\[(\d+)\]/.exec(m[3] ?? '');
  const inFile = cards.filter((c) => c.file === file);
  const c = i ? inFile[0] && loadCards(new Map([[file, files.get(file)]])).cards[Number(i[1])] : inFile[0];
  return `${c && c.t !== 'source' ? nameOf(byKey.get(c.key) ?? c) : m[2]}: ${m[3] ?? ''} ${m[4]}`;
};
async function outcome(r, pending) {
  local.set('panel-pending', null);
  const saved = r.status === 'ok' || r.stage === 'site'; // it is in main
  let issues = '';
  if (r.issues?.length) issues = r.issues.map((x) => `<p class="warn">${esc(issueText(x))}</p>`).join('');
  if (saved) {
    // Not published again even if the reload below fails.
    for (const k of pending.keys) await drop(k);
    await load();
    pane(true);
    drawList();
  }
  locked = false;
  if (r.status === 'ok') {
    say('Publicado', `Catálogo de especies v${r.catalog} y de productos v${r.products}. La app lo descarga la próxima vez que se abra con internet; el sitio puede tardar un par de minutos en mostrarlo.`);
  } else {
    dialog(`<h3>No se publicó</h3><p>${esc(r.message)}</p>${issues}<div class="end"><button data-do="close">Cerrar</button>${r.stage === 'site' ? '<button class="main" data-do="retry">Reintentar</button>' : ''}</div>`, {
      retry: () => { progress('Enviando al sitio'); send([], 'catalog: publish again', []).catch(failed); },
    });
  }
}

// ---------- start ----------

function login(error = '') {
  $('top').hidden = $('wrap').hidden = true;
  $('login').hidden = false;
  $('login').innerHTML = `<h2>Panel del catálogo</h2><p>Entra con tu clave de GitHub. Se guarda solo en este navegador.</p>${error ? `<p class="warn">${esc(error)}</p>` : ''}
    <form id="enter"><label>Clave de GitHub<input id="token" type="password" autocomplete="off" required></label><button class="main">Entrar</button></form>
    <h3>¿No tienes clave o venció?</h3><ol><li>Abre <a href="${NEW_TOKEN}" target="_blank" rel="noopener noreferrer">GitHub con el permiso ya elegido</a>.</li><li>En «Repository access» marca «Only select repositories» y elige Nemetonia.</li><li>Toca «Generate token», copia la clave y pégala arriba.</li></ol>`;
  $('enter').onsubmit = (e) => { e.preventDefault(); start($('token').value.trim()); };
}

async function start(token) {
  gh = new GitHub(token, REPO);
  $('login').hidden = false;
  $('login').innerHTML = '<h2>Panel del catálogo</h2><p id="status" role="status">Conectando</p>';
  try {
    drafts.clear();
    for (const d of await store.all('drafts').catch(() => [])) drafts.set(d.key, d);
    await load((t) => { $('status').textContent = t; });
  } catch (e) {
    if (e.status === 401) local.set('panel-token', null);
    login(e.message);
    return;
  }
  local.set('panel-token', token);
  $('login').hidden = true;
  $('login').innerHTML = '';
  $('top').hidden = $('wrap').hidden = false;
  setTab('species');
  counter();
  pane();
  drawList();
  const pending = JSON.parse(local.get('panel-pending') ?? 'null');
  if (pending) wait(pending).catch(failed);
}

$('review').onclick = () => review();
$('logout').onclick = () => dialog(`<h3>Cerrar sesión</h3><p>Se borra la clave de este navegador${drafts.size ? ` y también ${drafts.size === 1 ? 'la ficha' : `las ${drafts.size} fichas`} con cambios sin publicar` : ''}.</p><div class="end"><button data-do="close">Cancelar</button><button class="main" data-do="out">Cerrar sesión</button></div>`, {
  out: async () => { local.set('panel-token', null); local.set('panel-pending', null); await store.clear().catch(() => {}); location.reload(); },
});
$('tabs').onclick = (e) => { const t = e.target.dataset.t; if (t) { setTab(t); drawList(); $('list').scrollTop = 0; } };
$('q').oninput = $('f').onchange = () => { limit = 80; drawList(); };
$('list').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'more') { limit += 120; drawList(); } else openCard(b.dataset.key);
};

const saved = local.get('panel-token');
if (saved) start(saved);
else login();
