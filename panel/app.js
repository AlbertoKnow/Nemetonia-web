// The page: sign-in, list, card editor, review and publication.
import { ANIMAL_TRAITS, DIMS, DOSE_PURPOSES, FACTS, FREE_LICENCES, KINDS, MULTI_TRAITS, NUMERIC, PLANT_TRAITS, REVIEWER, SPECS, TAXA, UNITS, brandFile, brandKey, buildCommit, check, cited, draftOps, isCatalogFile, loadCards, mediaDir, rebase, searchKey, similar, slug, sourceKey, sourcesFile, speciesFile, tidy } from './lib/catalog.js?v=7b4819d298b3';
import { clone, getAt, prune, same } from './lib/yaml-edit.js?v=7b4819d298b3';
import { GitHub } from './lib/github.js?v=7b4819d298b3';
import * as store from './lib/store.js?v=7b4819d298b3';
import { field, value } from './lib/labels.js?v=7b4819d298b3';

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
const drafts = new Map(); // key → {key, t, of?, file, base, work, clash?, gone?}
const urls = new Map(); // media path → object URL
const openRows = new Set();
let tab = 'species';
let cur = null;
let limit = 80;

// ---------- data ----------

const workOf = (c) => drafts.get(c.key)?.work ?? c.base ?? {};
const isGone = (c) => !!drafts.get(c.key)?.gone;
const alive = (t) => cards.filter((c) => c.t === t && !isGone(c));
const productsOf = (c) => alive('product').filter((p) => p.file === c.file);
const usersOf = (c) => alive(c.of).filter((x) => cited(workOf(x)).has(workOf(c).id));
const ctx = {
  source: (k) => { const c = byKey.get(k); return c && !isGone(c) ? workOf(c) : undefined; },
  nameTaken: (n, k) => alive('species').some((c) => c.key !== k && speciesFile(workOf(c).scientific_name ?? '') === speciesFile(n)),
  brand: (c) => { const b = byKey.get(brandKey(c.file)); return b && !isGone(b) ? workOf(b) : undefined; },
  modelTaken: (m, c) => productsOf(c).some((p) => p.key !== c.key && searchKey(workOf(p).model ?? '') === searchKey(m)),
  brandTaken: (n, k) => alive('brand').some((b) => b.key !== k && searchKey(workOf(b).name ?? '') === searchKey(n)),
  medium: (code) => parameters.find((p) => p.code === code)?.medium,
};
const brandName = (c) => { const b = byKey.get(brandKey(c.file)); return (b && workOf(b).name) || ''; };
const nameOf = (c) => { const w = workOf(c); return (c.t === 'species' ? w.names?.es?.common || w.scientific_name : c.t === 'product' ? w.model : c.t === 'brand' ? w.name : w.title) || 'Sin nombre'; };
const subOf = (c) => {
  const w = workOf(c);
  if (c.t === 'species') return w.scientific_name;
  if (c.t === 'product') return `${brandName(c)} · ${value(w.equipment_kind ?? w.supply_category) ?? ''}`;
  if (c.t === 'brand') { const n = productsOf(c).length; return n === 1 ? '1 producto' : `${n} productos`; }
  return `${c.of === 'species' ? 'Especies' : 'Productos'}${w.author ? ` · ${w.author}` : ''}`;
};
/// Why [c] can't be deleted yet, or ''.
function inUse(c) {
  if (c.t === 'brand') {
    const n = productsOf(c).length;
    return n ? `Todavía tiene ${n === 1 ? '1 producto' : `${n} productos`}. Elimínalos primero.` : '';
  }
  if (c.t !== 'source') return '';
  const n = usersOf(c).length;
  if (n) return `La ${n === 1 ? 'usa 1 ficha' : `usan ${n} fichas`}. Quítala primero de ahí.`;
  return c.of === 'species' && cited(parameters).has(workOf(c).id) ? 'La usan los límites generales del agua, que no se editan aquí.' : '';
}
function problems(c) {
  if (!drafts.has(c.key)) return [];
  if (isGone(c)) return inUse(c) ? [{ path: [], msg: inUse(c) }] : [];
  return check(c, tidy(c, workOf(c), today()), ctx);
}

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
    if (d.gone && !card) { await drop(d.key); continue; }
    const next = rebase(d, card?.base);
    if (next) {
      if (next.base && !next.gone && !draftOps(next).length) await drop(d.key);
      else await save({ ...next, clash: false });
    } else await save({ ...d, clash: true });
    if (!card) addCard(d);
  }
  cards.sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'es'));
  if (cur) cur = byKey.get(cur.key) ?? null;
}
function addCard(d) {
  const c = { key: d.key, t: d.t, of: d.of, file: d.file, base: d.base };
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
    const file = `${slug(w.scientific_name ?? `${brandName(card)} ${w.model}`)}_${crypto.randomUUID().slice(0, 8)}.jpg`;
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
  brand: [['', 'Todas'], ['changed', 'Con cambios']],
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
    const state = isGone(c) ? (problems(c).length || drafts.get(c.key).clash ? 'Por corregir' : 'Se elimina') : drafts.has(c.key) ? (problems(c).length || drafts.get(c.key).clash ? 'Por corregir' : 'Editado') : 'published' in w && !w.published ? 'Oculto' : '';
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
  $('add').textContent = { species: 'Agregar especie', product: 'Agregar producto', brand: 'Agregar marca', source: 'Agregar fuente' }[t];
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
/// Sources at [path]; [fields] is what each one states, out of [options]
/// when the value comes from a closed list.
function sources(path, fields, kind = 'num', options) {
  const list = getAt(workOf(cur), path) ?? [];
  return list.map((s, i) => {
    const at = [...path, i];
    const src = ctx.source(sourceKey(cur, s.source));
    const key = JSON.stringify([cur.key, ...at]);
    return `<details class="src" data-row="${esc(key)}"${openRows.has(key) ? ' open' : ''}><summary>${esc(src?.title ?? s.source)}<br><span data-says="${P(at)}" data-fields="${esc(fields.join())}">${esc(says(s, fields))}${s.note ? ` · ${esc(s.note)}` : ''}</span></summary>
      <div class="stack"><div class="${fields.length > 1 ? 'two' : ''}">${fields.map((f) => input([...at, f], { kind, options, label: fields.length > 1 ? field(f) : 'Qué dice' })).join('')}</div>${input([...at, 'note'], { label: 'Nota: dónde o cómo lo dice' })}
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
  <section><h3>Clasificación</h3><div class="stack">${input(['taxon_group'], { options: TAXA[w.kind] ?? TAXA.animal })}${warnAt(['taxon_group'])}${checks(['habitats'], ['aquatic', 'terrestrial'])}${warnAt(['habitats'])}${checks(['water_types'], ['freshwater', 'brackish', 'saltwater'])}</div></section>
  <section><h3>Datos y sus fuentes</h3>${facts.map((f) => `<div class="val">${input([f], NUMERIC.has(f) ? { kind: 'num' } : { options: lists[f] })}${warnAt([f])}${sources(['facts', f, 'sources'], ['value'], 'text', lists[f])}</div>`).join('')}
  ${Object.entries(plant ? PLANT_TRAITS : ANIMAL_TRAITS).filter(([t]) => t !== 'invertebrate_type' || w.taxon_group === 'invertebrate').map(([t, options]) => `<div class="val">${MULTI_TRAITS.has(t) ? checks(['traits', t, 'value'], options, true) : input(['traits', t, 'value'], { label: field(t), options })}${warnAt(['traits', t])}${sources(['traits', t, 'sources'], ['value'], 'text', MULTI_TRAITS.has(t) ? undefined : options)}</div>`).join('')}</section>
  <section><h3>Rangos y sus fuentes</h3>${Object.keys(w.ranges ?? {}).map((k) => `<div class="val"><header><h4>${field(k)}</h4><button class="link" data-drop="${P(['ranges', k])}">Quitar rango</button></header><div class="four">${['min', 'max', 'ideal_min', 'ideal_max'].map((x) => input(['ranges', k, x], { kind: 'num' })).join('')}</div>${input(['ranges', k, 'rationale'], { label: 'Cómo se eligió (se lee en la app)' })}${warnAt(['ranges', k])}${sources(['ranges', k, 'sources'], ['min', 'max'])}</div>`).join('')}
  ${free.length ? `<label>Agregar un rango<select id="add-range"><option value="">Elige cuál</option>${free.map((p) => `<option value="${p.code}">${field(p.code)}</option>`).join('')}</select></label>` : ''}</section>`;
}

function productHtml(w) {
  const equipment = w.kind === 'equipment';
  const type = equipment ? 'equipment_kind' : 'supply_category';
  return `<section><h3>Nombre</h3><div class="two">${input(['model'])}${input(['line'], { options: ctx.brand(cur)?.lines ?? [] })}${input(['aliases'], { kind: 'csv' })}${equipment ? '' : input(['package_sizes'], { kind: 'nums', label: `${field('package_sizes')} (${w.unit})` })}</div>${warnAt(['model'])}${warnAt(['line'])}${warnAt(['package_sizes'])}${toggle('discontinued', 'Ya no se fabrica')}</section>
  <section><h3>Clasificación</h3><div class="stack"><div class="two">${input([type], { options: KINDS[w.kind] })}${equipment ? '' : input(['unit'], { options: UNITS })}</div>${warnAt([type])}${warnAt(['unit'])}${checks(['habitats'], ['aquatic', 'terrestrial'])}${checks(['water_types'], ['freshwater', 'brackish', 'saltwater'])}</div></section>
  <section><h3>Datos y sus fuentes</h3>${equipment ? SPECS.map((f) => `<div class="val">${input(['specs', f, 'value'], { kind: 'num', label: field(f) })}${warnAt(['specs', f])}${sources(['specs', f, 'sources'], ['value'])}</div>`).join('') : ''}
  <div class="val"><h4>Medidas</h4><div class="four">${DIMS.map((f) => input(['dimensions', f], { kind: 'num' })).join('')}</div>${warnAt(['dimensions'])}${sources(['dimensions', 'sources'], DIMS)}</div></section>
  ${equipment ? '' : `<section><h3>Dosis oficiales</h3>${(w.doses ?? []).map((d, i) => `<div class="val"><header><h4>${esc(value(d.purpose) ?? 'Dosis')}</h4><button class="link" data-cut="${P(['doses'])}" data-i="${i}">Quitar dosis</button></header><div class="two">${input(['doses', i, 'purpose'], { options: DOSE_PURPOSES })}${input(['doses', i, 'amount'], { kind: 'num', label: `Cantidad (${w.unit})` })}${input(['doses', i, 'per_volume_l'], { kind: 'num' })}${input(['doses', i, 'interval_days'], { kind: 'num' })}${input(['doses', i, 'treatment_days'], { kind: 'num' })}</div><div class="two">${input(['doses', i, 'note', 'es'], { label: 'Nota en español' })}${input(['doses', i, 'note', 'en'], { label: 'Nota en inglés' })}</div>${warnAt(['doses', i])}${sources(['doses', i, 'sources'], ['amount', 'per_volume_l', 'interval_days', 'treatment_days'])}</div>`).join('')}
    ${w.unit === 'tests' ? '' : '<button class="link" id="add-dose">Agregar una dosis</button>'}</section>
  <section>${checks(['warnings'], ['toxic_to_invertebrates', 'harms_plants', 'remove_carbon', 'turn_off_uv', 'increase_aeration', 'scaleless_fish_caution'])}</section>`}`;
}

function brandHtml(w) {
  const own = productsOf(cur);
  return `<section><h3>Datos</h3><div class="two">${input(['name'])}${input(['website'])}</div>${warnAt(['name'])}${warnAt(['website'])}</section>
  <section><h3>Líneas</h3><div class="stack">${(w.lines ?? []).map((l, i) => {
    const n = own.filter((p) => searchKey(workOf(p).line ?? '') === searchKey(l)).length;
    return `<div class="line"><input data-line="${i}" value="${esc(l)}" aria-label="Línea ${i + 1}" autocomplete="off">${n ? `<span class="muted">${n === 1 ? '1 producto' : `${n} productos`}</span>` : `<button class="link" data-cut="${P(['lines'])}" data-i="${i}">Quitar</button>`}</div>`;
  }).join('')}<label>Agregar una línea<input id="add-line" autocomplete="off" placeholder="Escribe el nombre y presiona Enter"></label></div>${warnAt(['lines'])}</section>
  <section><h3>Productos</h3><button class="link" data-new="product">Agregar producto de esta marca</button><div>${own.map((c) => `<button class="link" data-go="${esc(c.key)}">${esc(nameOf(c))}</button>`).join(' ')}</div></section>`;
}

const TYPES = { species: ['website', 'book', 'paper', 'database'], product: ['website', 'manual', 'label', 'datasheet'] };
function sourceHtml(w) {
  const used = usersOf(cur);
  return `<section class="stack"><div class="two">${input(['title'])}${input(['author'])}${input(['url'])}${input(['type'], { options: TYPES[cur.of] })}</div>${input(['license'])}${warnAt(['title'])}${warnAt(['url'])}${warnAt(['license'])}${/^https?:\/\//.test(w.url ?? '') ? `<p><a href="${esc(w.url)}" target="_blank" rel="noopener noreferrer">Abrir la fuente</a></p>` : ''}</section>
  <section><h3>${used.length === 1 ? 'La usa 1 ficha' : `La usan ${used.length} fichas`}</h3>${used.slice(0, 60).map((c) => `<button class="link" data-go="${esc(c.key)}">${esc(nameOf(c))}</button>`).join(' ')}${used.length > 60 ? `<p class="muted">y ${used.length - 60} más</p>` : ''}</section>`;
}

function pane(keep) {
  const el = $('pane');
  const y = el.scrollTop;
  if (!cur) { $('wrap').classList.remove('open'); el.innerHTML = '<p class="muted">Elige una ficha de la lista.</p>'; return; }
  const w = workOf(cur);
  const d = drafts.get(cur.key);
  const back = '<button class="link back" id="back">Volver a la lista</button>';
  if (d?.gone) {
    el.innerHTML = `${back}<div class="head"><div><h2 id="name"></h2><p id="sub"></p></div></div>
      <p class="gap">Se eliminará cuando publiques.</p>${d.clash ? '<p class="warn gap">Esta ficha cambió fuera del panel después de que la marcaras. <button class="link" data-keep="1">Eliminarla de todos modos</button></p>' : ''}${warnAt([])}
      <div id="undo" class="gap"><button data-undo="1">No eliminar</button></div>`;
    refresh();
    return;
  }
  const visible = cur.t === 'species' || cur.t === 'product';
  el.innerHTML = `${back}
    <div class="head"><div><h2 id="name"></h2><p id="sub"></p></div>${visible ? toggle('published', 'Visible en la app') : ''}</div>
    ${d?.clash ? '<div class="warn gap">Esta ficha también cambió fuera del panel. <button class="link" data-keep="1">Quedarme con lo mío</button><button class="link" data-undo="1">Usar la otra versión</button></div>' : ''}
    <div id="undo" class="gap"><button class="link" data-undo="1">${d && !d.base ? 'Descartar esta ficha nueva' : 'Deshacer los cambios de esta ficha'}</button></div>
    ${cur.t === 'source' ? sourceHtml(w) : cur.t === 'brand' ? brandHtml(w) : photosHtml(w) + (cur.t === 'species' ? speciesHtml(w) : productHtml(w))}
    <section class="acts">${cur.t === 'product' ? '<button id="copy">Duplicar</button>' : ''}${d && !d.base ? '' : '<button class="bad" id="remove">Eliminar</button>'}</section>`;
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
  if (t.id === 'add-line') {
    const name = t.value.trim();
    if (name) { edit(cur, (w) => { (w.lines ??= []).push(name); }); pane(true); $('add-line').focus(); drawList(); }
    return;
  }
  if (d.line) { renameLine(Number(d.line), t.value.trim()); return; }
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
  if (d.new) { newProduct(cur); return; }
  if (t.id === 'copy') { copyProduct(cur); return; }
  if (t.id === 'remove') { askRemove(cur); return; }
  if (d.cite) { pickSource(JSON.parse(d.cite)); return; }
  if (d.undo) {
    const isNew = !drafts.get(cur.key)?.base;
    if (isNew && inUse(cur)) { say('Todavía no se puede descartar', inUse(cur)); return; }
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
  if (cur && $('file') && e.dataTransfer.files.length) addPhotos([...e.dataTransfer.files]);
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
  const all = alive('source').filter((c) => c.of === of);
  dialog(`<h3>Agregar fuente</h3><label>Buscar entre las que ya existen<input id="s-q" type="search" autocomplete="off"></label><div class="pick" id="s-list"></div><div class="end"><button data-do="close">Cancelar</button><button data-do="fresh">Crear una nueva</button></div>`, {
    pick: ({ id }) => cite(id),
    fresh: () => newSource(of, (d) => cite(d.work.id)),
  });
  const draw = () => {
    const q = plain($('s-q').value.trim());
    $('s-list').innerHTML = all.filter((c) => plain(`${nameOf(c)} ${workOf(c).author ?? ''} ${workOf(c).url ?? ''}`).includes(q)).slice(0, 60)
      .map((c) => `<button data-do="pick" data-id="${esc(workOf(c).id)}">${esc(nameOf(c))}<br><span class="muted">${esc(workOf(c).author ?? workOf(c).url)}</span></button>`).join('') || '<p class="muted">Ninguna coincide.</p>';
  };
  $('s-q').oninput = draw;
  draw();
}

// ---------- new, copied and deleted cards ----------

const options = (list, on) => list.map((x) => `<option value="${esc(x)}"${x === on ? ' selected' : ''}>${esc(value(x))}</option>`).join('');
/// A dialog with a form. [make] returns the draft, or a text saying what is
/// missing.
function form(title, fields, make, then = (d) => openCard(d.key)) {
  let busy = false;
  const create = async () => {
    if (busy) return;
    const d = make((id) => $(id).value.trim());
    if (typeof d === 'string') { $('new-err').textContent = d; return; }
    busy = true;
    addCard({ ...d, base: null });
    await save({ ...d, base: null });
    close();
    then(d);
  };
  dialog(`<h3>${title}</h3><form class="stack" id="new">${fields}<p class="warn" id="new-err" role="alert"></p><div class="end"><button type="button" data-do="close">Cancelar</button><button class="main">Agregar</button></div></form>`);
  $('new').onsubmit = (e) => { e.preventDefault(); create(); };
}
const errorsIn = (errs, paths) => errs.filter((e) => paths.includes(e.path[0])).map((e) => e.msg).join(' ');

function newSpecies() {
  form('Especie nueva', `<label>Nombre científico<input id="new-name" autocomplete="off" placeholder="Paracheirodon innesi"></label><label>Qué es<select id="new-kind">${options(['animal', 'plant'])}</select></label><label>Grupo<select id="new-group">${options(TAXA.animal)}</select></label><label>Dónde vive<select id="new-habitat"><option value="aquatic">En el agua</option><option value="terrestrial">En tierra</option><option value="aquatic,terrestrial">En ambos</option></select></label>`, (v) => {
    const name = v('new-name').replace(/\s+/g, ' ');
    if (!/^[A-Z][a-z]+ \S/.test(name)) return 'Escribe el género y la especie, por ejemplo Betta splendens.';
    const id = crypto.randomUUID();
    const d = { key: `species:${id}`, t: 'species', file: speciesFile(name), work: { id, scientific_name: name, published: true, kind: v('new-kind'), taxon_group: v('new-group'), habitats: v('new-habitat').split(',') } };
    return errorsIn(check(d, d.work, ctx), ['scientific_name']) || d;
  });
  $('new-kind').onchange = (e) => { $('new-group').innerHTML = options(TAXA[e.target.value]); };
}

function newProduct(brand) {
  const brands = alive('brand').sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'es'));
  form('Producto nuevo', `<label>Marca<select id="new-brand">${brand ? '' : '<option value="">Elige la marca</option>'}${brands.map((b) => `<option value="${esc(b.file)}"${b === brand ? ' selected' : ''}>${esc(nameOf(b))}</option>`).join('')}</select></label><p class="muted">¿No está la marca? Agrégala primero en la pestaña Marcas.</p><label>Modelo<input id="new-model" autocomplete="off"></label><label>Tipo<select id="new-type"><option value="">Elige el tipo</option><optgroup label="Equipos">${KINDS.equipment.map((k) => `<option value="equipment ${k}">${esc(value(k))}</option>`).join('')}</optgroup><optgroup label="Insumos">${KINDS.supply.map((k) => `<option value="supply ${k}">${esc(value(k))}</option>`).join('')}</optgroup></select></label><label id="new-unit-row" hidden>Se mide en<select id="new-unit">${options(UNITS)}</select></label>`, (v) => {
    if (!v('new-brand')) return 'Elige la marca.';
    if (!v('new-type')) return 'Elige el tipo.';
    const [kind, type] = v('new-type').split(' ');
    const work = { id: crypto.randomUUID(), published: true, model: v('new-model'), kind, ...(kind === 'equipment' ? { equipment_kind: type } : { supply_category: type, unit: v('new-unit') }), habitats: ['aquatic'], water_types: ['freshwater'] };
    const d = { key: `product:${work.id}`, t: 'product', file: v('new-brand'), work };
    return errorsIn(check(d, work, ctx), ['model']) || d;
  });
  $('new-type').onchange = (e) => { $('new-unit-row').hidden = !e.target.value.startsWith('supply'); };
}
function copyProduct(card) {
  form('Duplicar producto', `<p>Se copian la marca, el tipo y las fuentes de «${esc(nameOf(card))}». Los números quedan vacíos para que pongas los del nuevo modelo.</p><label>Modelo<input id="new-model" autocomplete="off" value="${esc(workOf(card).model)}"></label>`, (v) => {
    const work = { ...similar(workOf(card), crypto.randomUUID()), model: v('new-model') };
    const d = { key: `product:${work.id}`, t: 'product', file: card.file, work };
    return errorsIn(check(d, work, ctx), ['model']) || d;
  });
  $('new-model').select();
}

function newBrand() {
  form('Marca nueva', '<label>Nombre<input id="new-name" autocomplete="off"></label><label>Página web<input id="new-web" inputmode="url" placeholder="https://"></label>', (v) => {
    const base = slug(v('new-name')) || 'marca';
    let id = base;
    for (let i = 2; byKey.has(`brand:${id}`); i++) id = `${base}_${i}`;
    const d = { key: `brand:${id}`, t: 'brand', file: brandFile(id), work: { id, name: v('new-name'), website: v('new-web') || undefined, lines: [] } };
    return check(d, d.work, ctx).map((e) => e.msg).join(' ') || d;
  });
}
/// Products carry the name of their line, so they change with it.
function renameLine(i, name) {
  const was = workOf(cur).lines[i];
  if (name && name !== was) {
    if (workOf(cur).lines.some((l, j) => j !== i && searchKey(l) === searchKey(name))) say('Esa línea ya existe', `${nameOf(cur)} ya tiene una línea con ese nombre.`);
    else {
      for (const p of productsOf(cur)) if (searchKey(workOf(p).line ?? '') === searchKey(was)) edit(p, (w) => { w.line = name; });
      edit(cur, (w) => { w.lines[i] = name; });
    }
  }
  pane(true);
  drawList();
}

function newSource(of, then) {
  form('Fuente nueva', `${of ? '' : '<label>Para<select id="s-of"><option value="species">Especies</option><option value="product">Productos</option></select></label>'}<label>Título<input id="s-title"></label><label>Enlace<input id="s-url" inputmode="url" placeholder="https://"></label><label>Autor o empresa<input id="s-author"></label><label>Tipo<select id="s-type">${options(TYPES[of ?? 'species'])}</select></label><label>Licencia<input id="s-license" value="All rights reserved; values cited with attribution, no text copied"></label>`, (v) => {
    const kind = of ?? v('s-of');
    const base = slug(v('s-title')).slice(0, 48) || 'fuente';
    let id = base;
    for (let i = 2; byKey.has(`source:${kind}:${id}`); i++) id = `${base}_${i}`;
    const work = prune({ id, type: v('s-type'), title: v('s-title'), author: v('s-author'), url: v('s-url'), license: v('s-license'), accessed_at: today() });
    return check({ t: 'source' }, work, ctx).map((e) => e.msg).join(' ') || { key: `source:${kind}:${id}`, t: 'source', of: kind, file: sourcesFile(kind), work };
  }, then);
  if (!of) $('s-of').onchange = (e) => { $('s-type').innerHTML = options(TYPES[e.target.value]); };
}

const LOSES = {
  species: 'Quien ya la tenga en un santuario verá «Especie no disponible en el catálogo» en lugar de su nombre, y dejará de recibir las alertas de esa especie.',
  product: 'Quien ya lo tenga registrado conserva sus datos, pero pierde el enlace a la ficha.',
};
function askRemove(card) {
  if (inUse(card)) { say('Todavía no se puede eliminar', inUse(card)); return; }
  dialog(`<h3>¿Eliminar ${esc(nameOf(card))}?</h3><p>Se quitará del catálogo cuando publiques.${workOf(card).published ? ` ${LOSES[card.t] ?? ''}` : ''}</p>${drafts.has(card.key) ? '<p class="gap">También se pierden los cambios que hiciste en esta ficha.</p>' : ''}<div class="end"><button data-do="close">Cancelar</button><button class="bad" data-do="yes">Eliminar</button></div>`, {
    yes: async () => {
      if (drafts.has(card.key)) await drop(card.key);
      await save({ key: card.key, t: card.t, of: card.of, file: card.file, base: card.base, work: clone(card.base), gone: true });
      close();
      pane();
      drawList();
    },
  });
}
$('add').onclick = () => ({ species: newSpecies, product: newProduct, brand: newBrand, source: newSource }[tab]());

const brief = (v) => (Array.isArray(v) ? (v.some((x) => typeof x === 'object') ? `${v.length}` : v.map(value).join(', '))
  : v === true ? 'sí' : v === false ? 'no' : v === undefined || v === null || v === '' ? 'vacío' : typeof v === 'object' ? 'completo' : value(v));
const pathName = (p) => p.filter((k) => typeof k !== 'number' && !['facts', 'ranges', 'traits', 'specs', 'names'].includes(k)).map(field).join(', ');
function changesOf(d) {
  if (d.gone) return ['<div><del>Se elimina</del></div>'];
  if (!d.base) return ['<div><ins>Ficha nueva</ins></div>'];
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
    const errs = [...new Set(problems(c).map((e) => (pathName(e.path) ? `${pathName(e.path)}: ${e.msg}` : e.msg)))];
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
    const list = [...drafts.values()].map((d) => ({ ...d, work: d.gone ? d.work : tidy(byKey.get(d.key), d.work, today()) }));
    const { texts, clashes, dropped } = buildCommit(files, list);
    if (clashes.length) throw new Error('Una ficha cambió fuera del panel. Recarga la página.');
    const entries = [...texts].map(([path, text]) => (text === null ? { path } : { path, text }));
    for (const d of list) {
      if (d.gone) continue;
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
  const c = i ? files.has(file) && loadCards(new Map([[file, files.get(file)]])).cards.filter((x) => x.t === 'product')[Number(i[1])] : inFile[0];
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
