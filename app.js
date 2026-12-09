'use strict';
// =====================================================================
//  Mis Rankings — app para puntuar comidas (y más adelante películas, etc.)
//  Con config.js completo usa Supabase (login Google, datos y fotos en la nube).
//  Sin config, funciona en "modo local": todo queda guardado en este navegador.
// =====================================================================

const CFG = window.RANKINGS_CONFIG || {};
const NUBE = !!(CFG.supabaseUrl && CFG.supabaseAnonKey);
const sb = NUBE ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey) : null;
const BUCKET = 'fotos';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
const junto = v => norm(v).replace(/[^a-z0-9]/g, '');
// Precio: d.precio + d.personas = la cuenta total de la salida (con todo), la misma para todos; d.precio_plato = lo que salió tu plato
const porPersona = d => d?.precio != null ? d.precio / (d.personas || 1) : null;
const precioRef = d => porPersona(d) ?? d?.precio_plato ?? null;
// Lo que queda del nombre después de la marca: "SushiClub Caballito" - "Sushi Club" = "Caballito"
function cortarDesde(s, n) { let c = 0, i = 0; while (i < s.length && c < n) { if (/[a-z0-9]/.test(norm(s[i]))) c++; i++; } return s.slice(i); }
const limpiarSuc = s => String(s || '').replace(/^[\s\-–—|·,:()]+|[\s\-–—|·,:()]+$/g, '').replace(/^(sucursal|suc\.?)\s+/i, '').trim();
function restoNombre(lugar, marca) { const a = junto(lugar), b = junto(marca); return b && a.length > b.length && a.startsWith(b) ? limpiarSuc(cortarDesde(lugar, b.length)) : ''; }
// Separa el nombre de Google en marca + sucursal: usa una marca que ya tengas, o lo que comparten las sucursales que trajo la búsqueda
function separarMarca(nombre, otrosNombres = []) {
  const J = junto(nombre);
  const marcas = [...new Set([...S.items, ...S.otros].map(i => i.datos?.lugar).filter(Boolean))]
    .filter(m => { const j = junto(m); return j.length >= 4 && J.length > j.length && J.startsWith(j); })
    .sort((a, b) => junto(a).length - junto(b).length);
  if (marcas[0]) return { marca: marcas[0], sucursal: restoNombre(nombre, marcas[0]) };
  const pal = nombre.trim().split(/\s+/), otros = otrosNombres.filter(o => o && junto(o) !== J).map(o => o.trim().split(/\s+/));
  for (let k = pal.length - 1; k >= 1; k--) {
    const pre = junto(pal.slice(0, k).join(' '));
    if (pre.length < 4) continue;
    const n = otros.filter(o => o.length > k - 1 && junto(o.slice(0, k).join(' ')) === pre).length;
    if (n >= (k === 1 ? 2 : 1)) return { marca: pal.slice(0, k).join(' '), sucursal: limpiarSuc(pal.slice(k).join(' ')) };
  }
  return { marca: nombre, sucursal: '' };
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const hoyISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const num = v => (v === '' || v == null || isNaN(+v)) ? null : +v;
const fmtNota = n => n == null ? '–' : (Math.round(n * 10) / 10).toString().replace('.', ',');
const claseNota = n => n == null ? 's0' : n < 5 ? 's1' : n < 7 ? 's2' : n < 8.5 ? 's3' : 's4';
const fmtFecha = iso => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${+d}/${+m}/${y.slice(2)}`; };
function fmtPrecio(n, moneda = 'ARS') {
  if (n == null) return '–';
  try { return new Intl.NumberFormat('es-AR', { style: 'currency', currency: moneda, maximumFractionDigits: 0 }).format(n); }
  catch (e) { return '$' + Math.round(n).toLocaleString('es-AR'); }
}
function toast(msg, ms = 2600) {
  const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), ms);
}

// ---------- Secciones ----------
// Cada sección es un tipo de cosa para puntuar. Por ahora solo Comidas está activa.
const SECCIONES = [
  { id: 'comidas', nombre: 'Comidas', emoji: '🍔', activa: true },
  { id: 'peliculas', nombre: 'Películas', emoji: '🎬', activa: false },
  { id: 'series', nombre: 'Series', emoji: '📺', activa: false },
];

// ---------- Opciones de Comidas ----------
const MODALIDADES = [
  { id: 'lugar', txt: 'Fui al lugar', ico: '🍽️' },
  { id: 'delivery', txt: 'Delivery', ico: '🛵' },
  { id: 'takeaway', txt: 'Take away', ico: '🥡' },
];
const CONVIENE = [
  { id: 'lugar', txt: 'Ir al lugar' },
  { id: 'delivery', txt: 'Pedir delivery' },
  { id: 'igual', txt: 'Da igual' },
];
const VOLVERIA = [
  { id: 'si', txt: 'Sí', ico: '👍' },
  { id: 'quizas', txt: 'Tal vez', ico: '🤔' },
  { id: 'no', txt: 'No', ico: '👎' },
];
const MOMENTOS = ['Desayuno', 'Almuerzo', 'Merienda', 'Cena', 'Picada'];
const PORCIONES = ['Chica', 'Justa', 'Abundante'];
const APPS = ['PedidosYa', 'Rappi', 'Directo al local', 'Otra'];
const COCINAS_BASE = ['Hamburguesa', 'Pizza', 'Parrilla', 'Pastas', 'Sushi', 'Empanadas', 'Milanesa', 'Café / Brunch',
  'Helado', 'Mexicana', 'Árabe', 'Peruana', 'China', 'Sándwich', 'Postre', 'Vegetariana'];
const EMOJI_COCINA = { hamburguesa: '🍔', pizza: '🍕', parrilla: '🥩', pastas: '🍝', sushi: '🍣', empanadas: '🥟', milanesa: '🍖',
  'cafe / brunch': '☕', helado: '🍦', mexicana: '🌮', arabe: '🧆', peruana: '🐟', china: '🥡', sandwich: '🥪', postre: '🍰', vegetariana: '🥗' };
const emojiDe = it => EMOJI_COCINA[norm(it.datos?.cocina)] || '🍽️';
const emojiCocina = c => EMOJI_COCINA[norm(c)] ? EMOJI_COCINA[norm(c)] + ' ' : '';
const txtDe = (lista, id) => (lista.find(o => o.id === id) || {}).txt || '';

// =====================================================================
//  Almacenamiento: local (IndexedDB) o nube (Supabase)
// =====================================================================
const idb = (() => {
  let dbp;
  const db = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('rankings', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('items', { keyPath: 'id' }); r.result.createObjectStore('fotos'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = async (store, mode, fn) => {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode); const req = fn(t.objectStore(store));
      t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error);
    });
  };
  return {
    all: s => tx(s, 'readonly', st => st.getAll()),
    get: (s, k) => tx(s, 'readonly', st => st.get(k)),
    put: (s, v, k) => tx(s, 'readwrite', st => k === undefined ? st.put(v) : st.put(v, k)),
    del: (s, k) => tx(s, 'readwrite', st => st.delete(k)),
  };
})();

let USER = null;
const urlCache = new Map(); // archivo -> {url, vence}

const store = NUBE ? {
  async cargar() {
    const filas = [];
    for (let desde = 0; ; desde += 1000) {
      const { data, error } = await sb.from('items').select('*').eq('user_id', USER.id).eq('borrado', false).range(desde, desde + 999);
      if (error) throw error;
      filas.push(...data);
      if (data.length < 1000) break;
    }
    try { localStorage.setItem('rk.cache.' + USER.id, JSON.stringify(filas)); } catch (e) {}
    return filas;
  },
  cache() { try { return JSON.parse(localStorage.getItem('rk.cache.' + USER.id) || '[]'); } catch (e) { return []; } },
  async guardar(it) {
    const { error } = await sb.from('items').upsert(limpiar(it));
    if (error) throw error;
  },
  async borrar(it) {
    const { error } = await sb.from('items').delete().eq('id', it.id);
    if (error) throw error;
    if (!esCompartida(it)) await this.borrarFotos(it.fotos || []); // si es compartida, las fotos las usan los demás
  },
  async subirFoto(key, grande, chica) {
    for (const [arch, blob] of [[key + '.jpg', grande], [key + '_t.jpg', chica]]) {
      const { error } = await sb.storage.from(BUCKET).upload(arch, blob, { contentType: 'image/jpeg', upsert: true, cacheControl: '31536000' });
      if (error) throw error;
    }
  },
  async borrarFotos(keys) {
    keys = keys.filter(k => k.startsWith(USER.id + '/')); // las fotos de un amigo no se tocan
    if (!keys.length) return;
    await sb.storage.from(BUCKET).remove(keys.flatMap(k => [k + '.jpg', k + '_t.jpg'])).catch(() => {});
  },
  async urls(archivos) {
    const ahora = Date.now(), faltan = archivos.filter(a => !(urlCache.get(a)?.vence > ahora));
    for (let i = 0; i < faltan.length; i += 200) {
      const { data } = await sb.storage.from(BUCKET).createSignedUrls(faltan.slice(i, i + 200), 60 * 60 * 24);
      (data || []).forEach(d => d.signedUrl && urlCache.set(d.path, { url: d.signedUrl, vence: ahora + 23 * 3600e3 }));
    }
    return archivos.map(a => urlCache.get(a)?.url || '');
  },
  nuevaClave(itemId) { return `${USER.id}/${itemId}/${uid()}`; },
} : {
  async cargar() { return (await idb.all('items')).filter(i => !i.borrado); },
  cache() { return []; },
  async guardar(it) { await idb.put('items', limpiar(it)); },
  async borrar(it) { await idb.del('items', it.id); await this.borrarFotos(it.fotos || []); },
  async subirFoto(key, grande, chica) { await idb.put('fotos', grande, key + '.jpg'); await idb.put('fotos', chica, key + '_t.jpg'); },
  async borrarFotos(keys) { for (const k of keys) { await idb.del('fotos', k + '.jpg'); await idb.del('fotos', k + '_t.jpg'); } },
  async urls(archivos) {
    return Promise.all(archivos.map(async a => {
      if (urlCache.has(a)) return urlCache.get(a).url;
      const blob = await idb.get('fotos', a); if (!blob) return '';
      const url = URL.createObjectURL(blob); urlCache.set(a, { url }); return url;
    }));
  },
  nuevaClave(itemId) { return `local/${itemId}/${uid()}`; },
};

// Deja solo las columnas que existen en la base
function limpiar(it) {
  const { id, seccion, titulo, puntaje, fecha, fotos, notas, etiquetas, datos, creado, grupo, ver } = it;
  const o = { id, seccion, titulo, puntaje, fecha, fotos: fotos || [], notas: notas || '', etiquetas: etiquetas || [], datos: datos || {}, grupo: grupo || id, ver: ver || 'yo' };
  if (creado) o.creado = creado;
  return o;
}

// Carga las fotos de los <img data-foto> que haya dentro de un elemento
async function hidratarFotos(raiz) {
  const imgs = [...raiz.querySelectorAll('img[data-foto]')];
  if (!imgs.length) return;
  const archivos = imgs.map(i => i.dataset.foto);
  try {
    const urls = await store.urls([...new Set(archivos)]);
    const mapa = Object.fromEntries([...new Set(archivos)].map((a, i) => [a, urls[i]]));
    imgs.forEach(i => { if (mapa[i.dataset.foto]) i.src = mapa[i.dataset.foto]; });
  } catch (e) { /* sin conexión: quedan sin foto */ }
}
const fotoChica = k => k + '_t.jpg';
const fotoGrande = k => k + '.jpg';

// Achica una foto del celular: grande (máx 1600px) y miniatura (400px)
async function prepararFoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const hacer = (max, q) => {
      const r = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * r); c.height = Math.round(img.naturalHeight * r);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return new Promise(res => c.toBlob(res, 'image/jpeg', q));
    };
    return { grande: await hacer(1600, 0.82), chica: await hacer(420, 0.78) };
  } finally { URL.revokeObjectURL(url); }
}

// =====================================================================
//  Estado y vistas
// =====================================================================
const S = {
  items: [], seccion: 'comidas', vista: 'lista', orden: localStorage.getItem('rk.orden2') || 'fecha',
  q: '', modalidad: '', cocina: '', volveria: false,
  otros: [],         // comidas de amigos que puedo ver
  quien: 'mias',     // 'mias' o 'amigos'
};
const itemsSeccion = () => S.items.filter(i => i.seccion === S.seccion);
const esMio = it => !it.user_id || it.user_id === USER?.id;
// Comida que comparte salida con alguien más (se unió a otra o alguien se sumó a la mía)
// Compartida = en la salida hay alguien más (no cuenta un segundo plato tuyo en tu propia salida)
const esCompartida = it => S.otros.some(o => o.grupo === it.grupo) || (!!it.grupo && it.grupo !== it.id && !S.items.some(i => i.id === it.grupo));
// Lo que se ve en la vista Amigos: lo visible de los amigos y lo mío que ven mis grupos
const itemsAmigos = () => [...S.otros, ...S.items.filter(i => (i.ver && i.ver !== 'yo') || esCompartida(i))].filter(i => i.seccion === S.seccion);
const enAmigos = () => S.quien === 'amigos';
const baseLista = () => enAmigos() ? itemsAmigos() : itemsSeccion();
const deSalida = g => [...S.items, ...S.otros].filter(i => i.grupo === g || i.id === g);
// La cuenta que ya cargó alguien de la salida (la primera que se cargó)
function cuentaDeSalida(g, excepto) {
  const x = deSalida(g).filter(i => i.id !== excepto && i.datos?.precio != null).sort((a, b) => (a.creado || '').localeCompare(b.creado || ''))[0];
  return x ? { precio: x.datos.precio, personas: x.datos.personas || 1, moneda: x.datos.moneda || 'ARS', de: x.user_id } : null;
}
const quienEs = uidX => uidX === USER?.id || !uidX ? 'Vos' : primerNombre(uidX);

function filtrados() {
  const q = norm(S.q);
  let l = baseLista().filter(it => {
    const d = it.datos || {};
    if (S.modalidad && d.modalidad !== S.modalidad) return false;
    if (S.cocina && norm(d.cocina) !== norm(S.cocina)) return false;
    if (S.volveria && d.volveria !== 'si') return false;
    if (S.compartidas && !enAmigos() && !esCompartida(it)) return false;
    if (q) {
      const txt = norm([it.titulo, d.lugar, d.sucursal, d.cocina, d.barrio, d.direccion, it.notas, d.con_quien, (it.etiquetas || []).join(' '), enAmigos() ? quienEs(it.user_id) : ''].join(' '));
      if (!q.split(/\s+/).every(p => txt.includes(p))) return false;
    }
    return true;
  });
  const precioP = it => precioRef(it.datos);
  const nulosAlFinal = (a, b, f, dir) => { const x = f(a), y = f(b); if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return dir * (x - y); };
  const porFecha = (a, b) => (b.fecha || '').localeCompare(a.fecha || '') || (b.creado || '').localeCompare(a.creado || '');
  const ord = {
    puntaje: (a, b) => nulosAlFinal(a, b, i => i.puntaje, -1) || porFecha(a, b),
    pc: (a, b) => nulosAlFinal(a, b, i => i.datos?.precio_calidad, -1) || nulosAlFinal(a, b, i => i.puntaje, -1),
    fecha: porFecha,   // por el día en que fuiste; el mismo día, lo último cargado primero
    barato: (a, b) => nulosAlFinal(a, b, precioP, 1),
    caro: (a, b) => nulosAlFinal(a, b, precioP, -1),
    az: (a, b) => (a.titulo || '').localeCompare(b.titulo || '', 'es'),
  }[S.orden];
  l.sort(ord);
  if (enAmigos() && S.vista === 'lista') {
    // Una tarjeta por salida: si fueron varios, se juntan
    const vistos = new Set();
    l = l.filter(it => { const g = it.grupo || it.id; if (vistos.has(g)) return false; vistos.add(g); return true; });
  }
  return l;
}

function cocinasUsadas() {
  const vistas = new Map();
  itemsSeccion().forEach(i => { const c = (i.datos?.cocina || '').trim(); if (c && !vistas.has(norm(c))) vistas.set(norm(c), c); });
  return [...vistas.values()].sort((a, b) => a.localeCompare(b, 'es'));
}

function render() {
  // Secciones
  $('secciones').innerHTML = SECCIONES.map(s => `<button class="sec ${s.id === S.seccion ? 'on' : ''} ${s.activa ? '' : 'pronto'}" data-sec="${s.id}">
    ${s.emoji} ${s.nombre}${s.activa ? '' : ' <small>pronto</small>'}</button>`).join('');

  renderQuien();
  renderPendientes();

  // Resumen
  const todos = baseLista();
  const conNota = todos.filter(i => i.puntaje != null);
  const prom = conNota.length ? conNota.reduce((s, i) => s + i.puntaje, 0) / conNota.length : null;
  const lugares = new Set(todos.map(i => norm(i.datos?.lugar)).filter(Boolean)).size;
  const nSal = enAmigos() ? new Set(todos.map(i => i.grupo || i.id)).size : todos.length;
  $('resumen').innerHTML = `<div><b>${nSal}</b><span>${enAmigos() ? 'salidas' : 'comidas'}</span></div>
    <div><b>${lugares}</b><span>lugares</span></div><div><b>${fmtNota(prom)}</b><span>promedio</span></div>`;

  // Filtros
  const cocinas = cocinasUsadas();
  $('filtros').innerHTML =
    `<button class="chip ${!S.modalidad ? 'on' : ''}" data-mod="">Todas</button>` +
    MODALIDADES.map(m => `<button class="chip ${S.modalidad === m.id ? 'on' : ''}" data-mod="${m.id}">${m.ico} ${m.txt}</button>`).join('') +
    `<span class="sep"></span><button class="chip ${S.volveria ? 'on' : ''}" data-volv="1">👍 Volvería</button>` +
    (NUBE && !enAmigos() ? `<button class="chip ${S.compartidas ? 'on' : ''}" data-comp="1">👥 Compartidas</button>` : '') +
    (cocinas.length ? `<span class="sep"></span>` + cocinas.map(c => `<button class="chip ${norm(S.cocina) === norm(c) ? 'on' : ''}" data-coc="${esc(c)}">${esc(c)}</button>`).join('') : '');
  $('orden').value = S.orden;

  document.querySelectorAll('.vistas button').forEach(b => b.classList.toggle('on', b.dataset.v === S.vista));
  ['lista', 'lugares', 'mapa'].forEach(v => $('v-' + v).classList.toggle('hidden', v !== S.vista));
  $('orden').classList.toggle('hidden', S.vista === 'mapa');

  if (S.vista === 'lista') renderLista();
  if (S.vista === 'lugares') renderLugares();
  if (S.vista === 'mapa') renderMapa();
}

function tarjeta(it) {
  const d = it.datos || {};
  const mod = MODALIDADES.find(m => m.id === d.modalidad);
  const pp = porPersona(d);
  const tags = [
    mod ? `${mod.ico} ${mod.txt}` : '',
    pp != null ? `<b>${fmtPrecio(pp, d.moneda)}</b>${d.personas > 1 ? ' c/u' : ''}` : d.precio_plato != null ? `plato <b>${fmtPrecio(d.precio_plato, d.moneda)}</b>` : '',
    d.precio_calidad != null ? `P/C <b>${fmtNota(d.precio_calidad)}</b>` : '',
    d.volveria ? (VOLVERIA.find(v => v.id === d.volveria) || {}).ico : '',
    !enAmigos() && esCompartida(it) ? '👥' : '',
    it.fecha ? fmtFecha(it.fecha) : '',
  ].filter(Boolean);
  if (enAmigos()) return tarjetaSalida(it);
  const foto = it.fotos?.[0];
  return `<button class="item" data-id="${esc(it.id)}">
    <div class="thumb">${foto ? `<img data-foto="${esc(fotoChica(foto))}" alt="">` : emojiDe(it)}</div>
    <div class="item-txt">
      <div class="item-t">${esc(it.titulo || 'Sin nombre')}</div>
      <div class="item-s">${esc([d.lugar, d.sucursal || d.barrio].filter(Boolean).join(' · ') || d.cocina || '')}</div>
      <div class="tags">${tags.map(t => `<span>${t}</span>`).join('')}</div>
    </div>
    <span class="nota ${claseNota(it.puntaje)}">${fmtNota(it.puntaje)}</span>
  </button>`;
}

// Tarjeta de una salida en la vista Amigos: quiénes fueron y el promedio de todos
function tarjetaSalida(it) {
  const todos = deSalida(it.grupo || it.id);
  const base = todos.find(esMio) || it, d = base.datos || {};
  const prom = (() => { const v = todos.map(x => x.puntaje).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; })();
  const porQuien = new Map(); todos.forEach(x => { const k = x.user_id || 'yo'; porQuien.set(k, [...(porQuien.get(k) || []), x]); });
  const quienes = [...porQuien.values()].map(xs => xs.length === 1 ? `${esc(quienEs(xs[0].user_id))} <b>${fmtNota(xs[0].puntaje)}</b>`
    : `${esc(quienEs(xs[0].user_id))}: ${xs.map(x => `${esc(x.titulo || '?')} <b>${fmtNota(x.puntaje)}</b>`).join(' · ')}`);
  const titulos = [...new Set(todos.map(x => x.titulo).filter(Boolean))];
  const foto = todos.find(x => x.fotos?.length)?.fotos[0];
  return `<button class="item" data-salida="${esc(it.grupo || it.id)}">
    <div class="thumb">${foto ? `<img data-foto="${esc(fotoChica(foto))}" alt="">` : emojiDe(base)}</div>
    <div class="item-txt">
      <div class="item-t">${esc(titulos.join(' + ') || 'Sin nombre')}</div>
      <div class="item-s">${esc([d.lugar, d.sucursal || d.barrio].filter(Boolean).join(' · ') || d.cocina || '')}</div>
      <div class="tags">${quienes.map(t => `<span>${t}</span>`).join('')}${base.fecha ? `<span>${fmtFecha(base.fecha)}</span>` : ''}</div>
    </div>
    <span class="nota ${claseNota(prom)}">${fmtNota(prom)}</span>
  </button>`;
}

function vacio(icono, texto) { return `<div class="vacio"><span class="big">${icono}</span>${texto}</div>`; }

function renderLista() {
  const sec = SECCIONES.find(s => s.id === S.seccion);
  if (!sec.activa) { $('v-lista').innerHTML = vacio(sec.emoji, `La sección ${sec.nombre} viene después.<br>Por ahora, a puntuar comidas.`); return; }
  const l = filtrados();
  $('v-lista').innerHTML = l.length ? `<div class="lista">${l.map(tarjeta).join('')}</div>`
    : enAmigos() ? vacio('👥', AM.equipos.length ? 'Todavía no hay nada visible en tus grupos.<br>Las comidas que tus amigos dejen visibles aparecen acá.' : 'Todavía no estás en ningún grupo.<br>Armá uno en el menú ⋯ → 👥 Grupos.')
    : itemsSeccion().length ? vacio('🔍', 'Nada coincide con esa búsqueda o filtro.')
    : vacio('🍽️', 'Todavía no puntuaste ninguna comida.<br>Tocá <b>＋</b> para agregar la primera.');
  hidratarFotos($('v-lista'));
}

// Agrupa las comidas por lugar
function agruparLugares(lista) {
  // Junta el mismo lugar aunque esté escrito distinto ("Sushi Club" y "SushiClub Caballito" en la misma esquina)
  const g = new Map();
  lista.forEach(it => {
    const d = it.datos || {}; const k = norm(d.lugar); if (!k) return;
    let clave = g.has(k) ? k : null;
    if (!clave) for (const [k2, L] of g) {
      const a = junto(d.lugar), b2 = junto(L.nombre);
      const geo = L.items.find(x => x.datos?.lat != null);
      if (a && b2 && a === b2) { clave = k2; break; }
      if (a && b2 && (a.includes(b2) || b2.includes(a)) && d.lat != null && geo && distKm({ lat: d.lat, lng: d.lng }, { lat: geo.datos.lat, lng: geo.datos.lng }) < 0.3) { clave = k2; break; }
    }
    if (!clave) { clave = k; g.set(k, { nombre: d.lugar, items: [] }); }
    g.get(clave).items.push(it);
  });
  const prom = (arr, f) => { const v = arr.map(f).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const masComun = arr => { const c = {}; arr.filter(Boolean).forEach(x => c[x] = (c[x] || 0) + 1); return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || null; };
  // Precio por persona: una vez por salida (la cuenta es la misma para todos los de la salida)
  const porSalida = its => { const vistos = new Set(), v = []; [...its].sort((a, b) => (a.creado || '').localeCompare(b.creado || '')).forEach(i => { const pp = porPersona(i.datos); const k = i.grupo || i.id; if (pp != null && !vistos.has(k)) { vistos.add(k); v.push(pp); } }); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  return [...g.values()].map(L => {
    const its = L.items.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
    // El nombre más corto es la marca ("Sushi Club" antes que "SushiClub Caballito")
    L.nombre = its.map(i => i.datos.lugar).sort((a, b) => junto(a).length - junto(b).length)[0] || L.nombre;
    const sucursales = sucursalesDe(its, L.nombre, prom);
    const conGeo = its.find(i => i.datos?.lat != null);
    return {
      ...L, items: its,
      puntaje: prom(its, i => i.puntaje), pc: prom(its, i => i.datos?.precio_calidad),
      precio: porSalida(its), plato: prom(its, i => i.datos?.precio_plato), sucursales,
      moneda: its.find(i => i.datos?.moneda)?.datos.moneda || 'ARS',
      conviene: masComun(its.map(i => i.datos?.conviene)), volveria: masComun(its.map(i => i.datos?.volveria)),
      cocina: masComun(its.map(i => i.datos?.cocina)), barrio: its.find(i => i.datos?.barrio)?.datos.barrio || '',
      ultima: its[0]?.fecha, foto: its.find(i => i.fotos?.length)?.fotos[0],
      lat: conGeo?.datos.lat, lng: conGeo?.datos.lng, maps_url: its.find(i => i.datos?.maps_url)?.datos.maps_url,
      direccion: its.find(i => i.datos?.direccion)?.datos.direccion || '',
      web: its.find(i => i.datos?.web)?.datos.web || '',
    };
  });
}

// Sucursales de una marca: se juntan por ubicación (a menos de 300 m) o por el nombre de la sucursal
function sucursalesDe(its, marca, prom) {
  const suc = [];
  its.forEach(it => {
    const d = it.datos || {}, etq = d.sucursal || restoNombre(d.lugar, marca);
    let s = d.lat != null ? suc.find(x => x.lat != null && distKm(x, { lat: d.lat, lng: d.lng }) < 0.3) : null;
    if (!s && etq) s = suc.find(x => norm(x.nombre) === norm(etq) && (x.lat == null || d.lat == null));
    if (!s && d.lat == null && !etq) s = suc.find(x => !x.nombre && x.lat == null);
    if (!s) { s = { nombre: '', lat: null, lng: null, items: [], direccion: '', barrio: '', maps_url: '' }; suc.push(s); }
    s.items.push(it);
    if (!s.nombre && etq) s.nombre = etq;
    if (s.lat == null && d.lat != null) { s.lat = d.lat; s.lng = d.lng; }
    for (const k of ['direccion', 'barrio', 'maps_url']) if (!s[k] && d[k]) s[k] = d[k];
  });
  suc.forEach(s => { s.puntaje = prom(s.items, i => i.puntaje); s.titulo = s.nombre || s.barrio || (s.direccion || '').split(',')[0] || 'Sin ubicación'; });
  return suc.sort((a, b) => b.items.length - a.items.length);
}

function renderLugares() {
  const ls = agruparLugares(filtrados());
  const ord = {
    puntaje: (a, b) => (b.puntaje ?? -1) - (a.puntaje ?? -1), pc: (a, b) => (b.pc ?? -1) - (a.pc ?? -1),
    fecha: (a, b) => (b.ultima || '').localeCompare(a.ultima || ''), barato: (a, b) => (a.precio ?? 1e15) - (b.precio ?? 1e15),
    caro: (a, b) => (b.precio ?? -1) - (a.precio ?? -1), az: (a, b) => a.nombre.localeCompare(b.nombre, 'es'),
  }[S.orden];
  ls.sort(ord);
  $('v-lugares').innerHTML = ls.length ? `<div class="lista">${ls.map(L => `<button class="item" data-lugar="${esc(norm(L.nombre))}">
      <div class="thumb logo-box">${L.foto ? `<img data-foto="${esc(fotoChica(L.foto))}" alt="">` : '<span class="sin-foto">📍</span>'}${imgLogo(L.web, L.foto ? 'logo-mini' : 'logo-grande')}</div>
      <div class="item-txt">
        <div class="item-t">${esc(L.nombre)}</div>
        <div class="item-s">${esc([L.cocina, L.sucursales.length > 1 ? `${L.sucursales.length} sucursales` : (L.sucursales[0]?.nombre || L.barrio)].filter(Boolean).join(' · '))}</div>
        <div class="tags"><span><b>${L.items.length}</b> ${L.items.length === 1 ? (enAmigos() ? 'reseña' : 'comida') : (enAmigos() ? 'reseñas' : 'comidas')}</span>
          ${enAmigos() ? `<span>👥 ${esc([...new Set(L.items.map(i => quienEs(i.user_id)))].join(', '))}</span>` : ''}
          ${L.precio != null ? `<span>~<b>${fmtPrecio(L.precio, L.moneda)}</b> c/u</span>` : L.plato != null ? `<span>plato ~<b>${fmtPrecio(L.plato, L.moneda)}</b></span>` : ''}
          ${L.pc != null ? `<span>P/C <b>${fmtNota(L.pc)}</b></span>` : ''}
          ${L.conviene ? `<span>Conviene: ${esc(txtDe(CONVIENE, L.conviene).toLowerCase())}</span>` : ''}</div>
      </div>
      <span class="nota ${claseNota(L.puntaje)}">${fmtNota(L.puntaje)}</span></button>`).join('')}</div>`
    : vacio('📍', 'Cuando cargues comidas con el nombre del lugar, acá vas a ver el ranking de lugares.');
  hidratarFotos($('v-lugares'));
  completarLogos();
}

let MAPA = null, CAPA = null;
function renderMapa() {
  const conGeo = filtrados().filter(i => i.datos?.lat != null && i.datos?.lng != null);
  $('mapa-vacio').classList.toggle('hidden', conGeo.length > 0);
  $('mapa-vacio').innerHTML = 'Ninguna comida tiene ubicación todavía. Al cargar una, usá <b>📍 Estoy acá</b> o buscá el lugar.';
  $('mapa').classList.toggle('hidden', !conGeo.length);
  if (!conGeo.length || !window.L) return;
  if (!MAPA) {
    MAPA = L.map('mapa', { zoomControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(MAPA);
    CAPA = L.layerGroup().addTo(MAPA);
  }
  CAPA.clearLayers();
  // Un pin por lugar (con el promedio), para no amontonar
  const lugares = agruparLugares(conGeo);
  const sueltos = conGeo.filter(i => !norm(i.datos?.lugar));
  const pts = [];
  lugares.forEach(L2 => L2.sucursales.filter(s => s.lat != null).forEach(s => {
    const m = L.marker([s.lat, s.lng], { icon: L.divIcon({ className: '', html: `<div class="pin ${claseNota(s.puntaje)}">${fmtNota(s.puntaje)}</div>`, iconSize: [34, 26], iconAnchor: [17, 13] }) });
    m.bindPopup(`<b>${esc(L2.nombre)}</b>${L2.sucursales.length > 1 && s.nombre ? ` · ${esc(s.nombre)}` : ''}<br>${s.items.length} ${s.items.length === 1 ? 'comida' : 'comidas'} · prom. ${fmtNota(s.puntaje)}<br><a href="#" class="pop-btn" data-lugar="${esc(norm(L2.nombre))}">Ver lugar →</a>`);
    m.addTo(CAPA); pts.push([s.lat, s.lng]);
  }));
  sueltos.forEach(it => {
    const m = L.marker([it.datos.lat, it.datos.lng], { icon: L.divIcon({ className: '', html: `<div class="pin ${claseNota(it.puntaje)}">${fmtNota(it.puntaje)}</div>`, iconSize: [34, 26], iconAnchor: [17, 13] }) });
    m.bindPopup(`<b>${esc(it.titulo)}</b><br><a href="#" class="pop-btn" data-id="${esc(it.id)}">Ver →</a>`);
    m.addTo(CAPA); pts.push([it.datos.lat, it.datos.lng]);
  });
  setTimeout(() => {
    MAPA.invalidateSize();
    if (pts.length === 1) MAPA.setView(pts[0], 15); else MAPA.fitBounds(pts, { padding: [30, 30], maxZoom: 16 });
  }, 30);
}

// =====================================================================
//  Hoja: detalle de una comida
// =====================================================================
function abrirHoja(html) {
  $('hoja-in').innerHTML = html; $('hoja').classList.remove('hidden'); $('hoja-in').scrollTop = 0;
  document.body.classList.add('bloqueado');
}
function cerrarHoja() {
  $('hoja').classList.add('hidden'); $('hoja-in').innerHTML = ''; document.body.classList.remove('bloqueado');
  if (MINI) { MINI.remove(); MINI = null; }
  if (F) iaReiniciar();
  F = null;
}
const linkMaps = d => d.maps_url || (d.lat != null ? `https://www.google.com/maps/search/?api=1&query=${d.lat},${d.lng}`
  : d.lugar ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([d.lugar, d.direccion].filter(Boolean).join(' '))}` : '');
const linkComoLlegar = d => d.lat != null ? `https://www.google.com/maps/dir/?api=1&destination=${d.lat},${d.lng}` : '';

// Lista de datos de una comida para mostrar (la propia o la reseña de un amigo)
function datosDe(it) {
  const d = it.datos || {};
  const pp = d.precio != null && d.personas > 1 ? d.precio / d.personas : null;
  return [
    ['Plato', d.precio_plato != null ? fmtPrecio(d.precio_plato, d.moneda) : null],
    ['Cuenta (con todo)', d.precio != null ? fmtPrecio(d.precio, d.moneda) + (d.personas > 1 ? ` entre ${d.personas} · ${fmtPrecio(pp, d.moneda)} c/u` : '') : null],
    ['Sucursal', d.sucursal],
    ['Precio / calidad', d.precio_calidad != null ? fmtNota(d.precio_calidad) + ' / 10' : null],
    ['Cómo fue', MODALIDADES.find(m => m.id === d.modalidad)?.txt + (d.modalidad === 'delivery' && d.app ? ` (${d.app})` : '')],
    ['Conviene', txtDe(CONVIENE, d.conviene)],
    ['¿Volvería?', d.volveria ? (VOLVERIA.find(v => v.id === d.volveria) || {}).ico + ' ' + txtDe(VOLVERIA, d.volveria) : null],
    ['Tipo de comida', d.cocina],
    ['Momento', d.momento],
    ['Atención', d.atencion != null ? fmtNota(d.atencion) + ' / 10' : null],
    ['Ambiente', d.ambiente != null ? fmtNota(d.ambiente) + ' / 10' : null],
    ['Porción', d.porcion],
    ['Espera', d.espera != null ? d.espera + ' min' : null],
    ['Con quién', [...(d.con || []).map(quienEs), d.con_quien].filter(Boolean).join(', ') || null],
    ['Fecha', it.fecha ? fmtFecha(it.fecha) : null],
  ].filter(([, v]) => v && !String(v).startsWith('undefined'));
}

function verItem(id) {
  const it = S.items.find(i => i.id === id); if (!it) return;
  const d = it.datos || {};
  const datos = datosDe(it);
  const fotos = it.fotos || [];
  const maps = linkMaps(d), llegar = linkComoLlegar(d);
  abrirHoja(`
    <div class="hoja-top"><button class="link" data-acc="cerrar">Cerrar</button><h2></h2><button class="link" data-acc="editar" data-id="${esc(it.id)}">Editar</button></div>
    ${fotos.length ? `<div class="carrusel ${fotos.length > 1 ? 'varias' : ''}">${fotos.map(k => `<img data-foto="${esc(fotoGrande(k))}" data-zoom="1" alt="">`).join('')}</div>` : ''}
    <div class="det-cab"><div style="flex:1;min-width:0"><h2>${esc(it.titulo)}</h2>
      <div class="muted">${esc([d.lugar, d.sucursal, d.barrio].filter(Boolean).join(' · '))}</div>
      ${NUBE && AM.equipos.length ? `<div class="small muted">${esc(txtVer(it.ver))}</div>` : ''}</div>
      <span class="nota ${claseNota(it.puntaje)}">${fmtNota(it.puntaje)}</span></div>
    <div class="bloque"><div class="datos">${datos.map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div></div>
    ${it.notas ? `<div class="bloque"><h3>Notas</h3><div class="notas-txt">${esc(it.notas)}</div></div>` : ''}
    ${it.etiquetas?.length ? `<div class="bloque"><h3>Etiquetas</h3><div class="chips">${it.etiquetas.map(t => `<span class="chip">${esc(t)}</span>`).join('')}</div></div>` : ''}
    ${(d.direccion || maps) ? `<div class="bloque"><h3>Ubicación</h3>${d.direccion ? `<div>${esc(d.direccion)}</div>` : ''}
      ${d.lat != null ? `<div id="det-mapa" class="mini-mapa"></div>` : ''}
      <div class="btns" style="margin-top:10px">${maps ? `<a class="btn" href="${esc(maps)}" target="_blank" rel="noopener">🗺️ Ver en Maps</a>` : ''}
      ${llegar ? `<a class="btn" href="${esc(llegar)}" target="_blank" rel="noopener">🧭 Cómo llegar</a>` : ''}</div></div>` : ''}
    ${NUBE ? `<div id="det-grupo"></div>` : ''}
    <div class="btns">
      ${NUBE ? `<button class="btn" data-acc="compartir" data-id="${esc(it.id)}">👥 Compartir</button>` : ''}
      <button class="btn" data-acc="otro-plato" data-id="${esc(it.id)}">🍰 Otro plato en esta salida</button>
      ${d.lugar ? `<button class="btn" data-acc="otra" data-id="${esc(it.id)}">➕ Otra vez acá</button>` : ''}
      <button class="btn peligro" data-acc="borrar" data-id="${esc(it.id)}">🗑️ Borrar</button>
    </div>`);
  hidratarFotos($('hoja-in'));
  if (NUBE) mostrarGrupo(it);
  if (d.lat != null && window.L) setTimeout(() => {
    const m = L.map('det-mapa', { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false }).setView([d.lat, d.lng], 16);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(m);
    L.marker([d.lat, d.lng], { icon: L.divIcon({ className: '', html: `<div class="pin ${claseNota(it.puntaje)}">${fmtNota(it.puntaje)}</div>`, iconSize: [34, 26], iconAnchor: [17, 13] }) }).addTo(m);
    MINI = m;
  }, 50);
}

function verLugar(clave) {
  const L2 = agruparLugares(baseLista()).find(l => norm(l.nombre) === clave); if (!L2) return;
  const maps = linkMaps({ ...L2, lugar: L2.nombre });
  abrirHoja(`
    <div class="hoja-top"><button class="link" data-acc="cerrar">Cerrar</button><h2></h2><span style="width:50px"></span></div>
    <div class="det-cab">${L2.web && logoDe(L2.web) ? `<span class="logo-box logo-cab">${imgLogo(L2.web, 'logo-grande')}</span>` : ''}<div style="flex:1;min-width:0"><h2>${esc(L2.nombre)}</h2>
      <div class="muted">${esc([L2.cocina, L2.sucursales.length > 1 ? `${L2.sucursales.length} sucursales` : (L2.sucursales[0]?.nombre || L2.barrio)].filter(Boolean).join(' · '))}</div></div>
      <span class="nota ${claseNota(L2.puntaje)}">${fmtNota(L2.puntaje)}</span></div>
    <div class="bloque"><div class="datos">
      <div><span>${enAmigos() ? 'Reseñas' : 'Comidas puntuadas'}</span><b>${L2.items.length}</b></div>
      ${enAmigos() ? `<div><span>Fueron</span><b>${esc([...new Set(L2.items.map(i => quienEs(i.user_id)))].join(', '))}</b></div>` : ''}
      <div><span>Por persona (con todo)</span><b>${L2.precio != null ? fmtPrecio(L2.precio, L2.moneda) : '–'}</b></div>
      ${L2.plato != null ? `<div><span>Plato promedio</span><b>${fmtPrecio(L2.plato, L2.moneda)}</b></div>` : ''}
      <div><span>Precio / calidad</span><b>${fmtNota(L2.pc)}</b></div>
      <div><span>Conviene</span><b>${esc(txtDe(CONVIENE, L2.conviene) || '–')}</b></div>
      <div><span>¿Volvería?</span><b>${esc(txtDe(VOLVERIA, L2.volveria) || '–')}</b></div>
      <div><span>Última vez</span><b>${fmtFecha(L2.ultima) || '–'}</b></div>
    </div>${L2.sucursales.length > 1 ? '' : `${L2.direccion ? `<div class="small muted" style="margin-top:10px">${esc(L2.direccion)}</div>` : ''}
    ${maps ? `<div class="btns" style="margin-top:10px"><a class="btn" href="${esc(maps)}" target="_blank" rel="noopener">🗺️ Ver en Maps</a>
      ${L2.lat != null ? `<a class="btn" href="${esc(linkComoLlegar(L2))}" target="_blank" rel="noopener">🧭 Cómo llegar</a>` : ''}
      ${L2.web ? `<a class="btn" href="${esc(L2.web)}" target="_blank" rel="noopener">🌐 Web</a>` : ''}</div>` : ''}`}</div>
    ${L2.sucursales.length > 1 ? `<div class="bloque"><h3>Sucursales</h3>${L2.sucursales.map(s => { const u = linkMaps({ ...s, lugar: L2.nombre }); return `<div class="grupo-fila"><span class="nota chica ${claseNota(s.puntaje)}">${fmtNota(s.puntaje)}</span>
      <div style="flex:1;min-width:0"><b>${esc(s.titulo)}</b> · ${s.items.length} ${s.items.length === 1 ? (enAmigos() ? 'reseña' : 'comida') : (enAmigos() ? 'reseñas' : 'comidas')}
      ${s.direccion ? `<div class="small muted">${esc(s.direccion)}</div>` : ''}</div>
      ${u ? `<a class="btn chico" href="${esc(u)}" target="_blank" rel="noopener">🗺️</a>` : ''}</div>`; }).join('')}</div>` : ''}
    <div class="lista">${[...L2.items].sort((a, b) => (b.puntaje ?? -1) - (a.puntaje ?? -1)).map(i => esMio(i) && !enAmigos() ? tarjeta(i) : tarjetaResena(i)).join('')}</div>
    <div class="btns" style="margin-top:12px"><button class="btn" data-acc="otra" data-id="${esc(L2.items[0].id)}">➕ Otra vez acá</button></div>`);
  hidratarFotos($('hoja-in'));
}

// Una reseña suelta (de cualquiera) que abre su salida
function tarjetaResena(it) {
  const d = it.datos || {}, foto = it.fotos?.[0];
  return `<button class="item" data-salida="${esc(it.grupo || it.id)}">
    <div class="thumb">${foto ? `<img data-foto="${esc(fotoChica(foto))}" alt="">` : emojiDe(it)}</div>
    <div class="item-txt"><div class="item-t">${esc(it.titulo || 'Sin nombre')}</div>
      <div class="item-s">${esc(quienEs(it.user_id))}${it.fecha ? ' · ' + fmtFecha(it.fecha) : ''}</div>
      <div class="tags">${d.precio_calidad != null ? `<span>P/C <b>${fmtNota(d.precio_calidad)}</b></span>` : ''}${d.volveria ? `<span>${(VOLVERIA.find(v => v.id === d.volveria) || {}).ico}</span>` : ''}</div></div>
    <span class="nota ${claseNota(it.puntaje)}">${fmtNota(it.puntaje)}</span></button>`;
}

async function borrarItem(id) {
  const it = S.items.find(i => i.id === id); if (!it) return;
  if (!confirm(`¿Borrar "${it.titulo}"${it.fotos?.length ? ' y sus fotos' : ''}? No se puede deshacer.`)) return;
  try {
    await store.borrar(it);
    S.items = S.items.filter(i => i.id !== id);
    cerrarHoja(); render(); toast('Borrado');
  } catch (e) { toast('No se pudo borrar: ' + (e.message || e)); }
}

// =====================================================================
//  Hoja: formulario (nuevo / editar)
// =====================================================================
let F = null;      // lo que se está editando
let MINI = null;   // mapa chico del formulario o del detalle

function escala(nombre, etiqueta, valor) {
  const set = valor != null;
  return `<div class="escala ${set ? 'set' : ''}" data-escala="${nombre}">
    <div class="escala-top"><span class="lbl">${etiqueta}</span><button type="button" class="x" data-quitar="${nombre}">quitar</button>
      <span class="nota chica ${claseNota(valor)}">${fmtNota(valor)}</span></div>
    <input type="range" min="1" max="10" step="0.5" value="${set ? valor : 7}" data-esc="${nombre}"></div>`;
}
const chipsUna = (grupo, opciones, valor) => `<div class="chips" data-grupo="${grupo}">${opciones.map(o => {
  const id = typeof o === 'string' ? o : o.id, txt = typeof o === 'string' ? o : (o.ico ? o.ico + ' ' : '') + o.txt;
  return `<button type="button" class="chip ${valor === id ? 'on' : ''}" data-val="${esc(id)}">${esc(txt)}</button>`;
}).join('')}</div>`;

function nuevoItem(base) {
  const d = base?.datos || {};
  const lugarDatos = base ? { lugar: d.lugar, sucursal: d.sucursal, web: d.web, place_id: d.place_id, direccion: d.direccion, barrio: d.barrio, lat: d.lat, lng: d.lng, maps_url: d.maps_url, cocina: d.cocina } : {};
  return { id: uid(), seccion: 'comidas', titulo: '', puntaje: null, fecha: hoyISO(), fotos: [], notas: '', etiquetas: [],
    datos: { moneda: 'ARS', personas: 1, modalidad: 'lugar', ...lugarDatos } };
}

function abrirForm(it, esNuevo) {
  F = { it: structuredClone(it), esNuevo, nuevas: [], quitadas: [], geoRes: [] };
  if (NUBE && !F.it.ver) F.it.ver = esNuevo ? verDefecto() : 'yo';
  // Si alguien de la salida ya cargó la cuenta, viene completa
  const c = F.it.grupo && F.it.grupo !== F.it.id ? cuentaDeSalida(F.it.grupo, F.it.id) : null;
  if (c && F.it.datos.precio == null) Object.assign(F.it.datos, { precio: c.precio, personas: c.personas, moneda: c.moneda });
  F.cuentaDe = c && c.de && c.de !== USER?.id ? c.de : null;
  iaReiniciar();
  dibujarForm();
}

// ---------- Carga con IA ----------
// Caja estilo chat: escribís, o tocás el micrófono y dictás. El dictado lo hace el navegador
// del teléfono (gratis, con el servicio de voz de Google o Apple; a OpenAI no va ningún audio):
// el texto aparece en la caja y lo podés corregir.
// Recién al tocar ↑ se manda el TEXTO (y la foto, si hay) a la IA para completar la ficha.
const IA = { grabando: false, cerrando: false, enviando: false, voz: null, base: '', previo: '', sesion: '',
  inicio: 0, timer: null, texto: '', mensaje: '' };
const ICO_MIC = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
const ICO_STOP = '<svg viewBox="0 0 24 24" width="18" height="18"><rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor"/></svg>';
const ICO_ENVIAR = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const ES_ANDROID = /Android/i.test(navigator.userAgent);

function iaReiniciar() {
  iaCortarGrabacion();
  Object.assign(IA, { grabando: false, cerrando: false, enviando: false, base: '', previo: '', sesion: '', texto: '', mensaje: '' });
}
function iaCortarGrabacion() {
  if (IA.voz) { IA.voz.onend = IA.voz.onresult = IA.voz.onerror = null; try { IA.voz.abort(); } catch (e) {} }
  clearInterval(IA.timer);
  IA.voz = null;
}
function iaRedibujar(leer = true) {
  // Vuelve a dibujar el formulario sin perder lo escrito
  if (leer) leerForm();
  if ($('ia-texto')) IA.texto = $('ia-texto').value;
  const scroll = $('hoja-in').scrollTop;
  if (MINI) { MINI.remove(); MINI = null; }
  dibujarForm();
  $('hoja-in').scrollTop = scroll;
}
function iaAjustarAlto() {
  const t = $('ia-texto'); if (!t) return;
  t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 260) + 'px';
}
function iaEstado(html) { const e = $('ia-estado'); if (e) e.innerHTML = html || ''; }
function iaPintar() {
  // Actualiza solo la caja (sin redibujar el formulario)
  const caja = $('ia-caja'); if (!caja) return;
  const dictando = IA.grabando || IA.cerrando;
  caja.classList.toggle('grabando', dictando);
  caja.classList.toggle('ocupada', IA.enviando);
  $('ia-mic').innerHTML = dictando ? ICO_STOP : ICO_MIC;
  $('ia-mic').setAttribute('aria-label', dictando ? 'Terminar de dictar' : 'Dictar');
  $('ia-mic').disabled = IA.enviando || IA.cerrando;
  $('ia-enviar').disabled = dictando || IA.enviando;
  $('ia-texto').readOnly = dictando || IA.enviando;
}
const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const unir = (...p) => p.map(x => (x || '').trim()).filter(Boolean).join(' ');

function iaMostrarDictado() {
  const t = $('ia-texto'); if (!t) return;
  const dicho = unir(IA.previo, IA.sesion);
  t.value = IA.base && dicho ? IA.base + '\n' + dicho : (IA.base || dicho);
  iaAjustarAlto();
  t.scrollTop = t.scrollHeight;
}

function iaMic() {
  if (IA.cerrando) return;
  if (IA.grabando) { iaTerminarDictado(); return; }
  if (!SR) { toast('Este navegador no tiene dictado: usá el micrófono del teclado del celu o escribilo.'); $('ia-texto').focus(); return; }
  IA.base = $('ia-texto').value.trim();
  IA.previo = ''; IA.sesion = '';
  IA.grabando = true; IA.inicio = Date.now();
  iaPintar();
  const tick = () => iaEstado(`<span class="ia-punto"></span> Escuchando… ${mmss(Math.round((Date.now() - IA.inicio) / 1000))} · tocá ■ cuando termines`);
  tick(); IA.timer = setInterval(tick, 500);
  iaEscuchar();
}

// Una "sesión" del reconocimiento de voz. El navegador la corta sola tras un silencio,
// así que mientras sigas dictando se vuelve a arrancar y se va sumando el texto.
function iaEscuchar() {
  let v;
  try { v = new SR(); } catch (e) { iaFinDictado('⚠️ No se pudo usar el dictado. Escribilo en la caja.'); return; }
  v.lang = 'es-AR';
  v.continuous = !ES_ANDROID;   // en Android el modo continuo repite frases
  v.interimResults = true;
  v.onresult = e => {
    let txt = '';
    for (let i = 0; i < e.results.length; i++) txt += ' ' + e.results[i][0].transcript;
    IA.sesion = txt.trim();
    iaMostrarDictado();
  };
  v.onerror = e => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { IA.grabando = false; iaFinDictado('⚠️ No diste permiso para usar el micrófono.'); }
    else if (e.error === 'network') { IA.grabando = false; iaFinDictado('⚠️ El dictado necesita internet. Probá de nuevo o escribilo.'); }
  };
  v.onend = () => {
    if (IA.voz !== v) return;
    IA.previo = unir(IA.previo, IA.sesion); IA.sesion = '';
    if (IA.grabando) { try { v.start(); return; } catch (e) { iaEscuchar(); return; } }
    iaFinDictado();
  };
  IA.voz = v;
  try { v.start(); } catch (e) { iaFinDictado('⚠️ No se pudo usar el dictado. Escribilo en la caja.'); }
}

function iaTerminarDictado() {
  // Deja que llegue lo último que dijiste antes de habilitar la caja para corregir
  IA.grabando = false; IA.cerrando = true;
  clearInterval(IA.timer);
  iaPintar();
  iaEstado('<span class="ia-girando"></span> Terminando…');
  const v = IA.voz;
  try { v?.stop(); } catch (e) {}
  setTimeout(() => { if (IA.cerrando && IA.voz === v) iaFinDictado(); }, 1500);
}

function iaFinDictado(aviso) {
  if (IA.voz) { IA.voz.onend = IA.voz.onresult = IA.voz.onerror = null; try { IA.voz.abort(); } catch (e) {} }
  IA.voz = null; IA.grabando = false; IA.cerrando = false;
  clearInterval(IA.timer);
  if (!F || !$('ia-texto')) return;
  iaPintar();
  const algo = unir(IA.previo, IA.sesion);
  iaEstado(aviso || (algo ? 'Revisá el texto (podés corregirlo) y tocá <b>↑</b> para completar la ficha.' : 'No se escuchó nada. Probá de nuevo.'));
  iaAjustarAlto();
  if (algo) $('ia-texto').focus();
}

async function iaLlamar(fd) {
  const { data, error } = await sb.functions.invoke('cargar-ia', { body: fd });
  let res = data;
  if (error) { try { res = await error.context.json(); } catch (e) { res = { error: navigator.onLine ? error.message : 'Sin conexión' }; } }
  if (!res || res.error) throw new Error(res?.error || 'Sin respuesta');
  return res;
}

async function iaCompletar() {
  if (IA.grabando || IA.cerrando || IA.enviando) return;
  IA.texto = $('ia-texto').value.trim();
  const foto = F.nuevas[0]?.chica;
  if (!IA.texto && !foto) { toast('Escribí o dictá cómo fue (o agregá una foto)'); $('ia-texto').focus(); return; }
  const fd = new FormData();
  if (IA.texto) fd.append('texto', IA.texto);
  if (foto) fd.append('foto', foto, 'foto.jpg');
  fd.append('hoy', hoyISO());
  fd.append('lugares', agruparLugares(itemsSeccion()).map(L2 => L2.nombre).join(', '));
  IA.enviando = true; iaPintar();
  iaEstado('<span class="ia-girando"></span> Completando la ficha…');
  try {
    const res = await iaLlamar(fd);
    if (!F) return;
    leerForm();
    const n = aplicarIA(res.datos || {});
    IA.mensaje = n ? `✓ Completé ${n} ${n === 1 ? 'campo' : 'campos'}. Revisá abajo y guardá.` : 'No encontré datos para completar. Probá contando un poco más.';
    if (F.iaAmigos?.length) IA.mensaje += `<br>👤 Marqué a ${esc(F.iaAmigos.map(primerNombre).join(' y '))}: le avisamos cuando guardes.`;
    IA.enviando = false;
    iaRedibujar(false);
    if (F.it.datos.lugar && (F.it.datos.lat == null || F.ubicDeFoto)) autoLugar();
  } catch (e) {
    IA.enviando = false; iaPintar();
    iaEstado('⚠️ ' + (e.message || e));
  }
}

// Pasa lo que devolvió la IA a la ficha. Solo pisa lo que la IA sí completó.
function aplicarIA(r) {
  const it = F.it, d = it.datos;
  let n = 0;
  const poner = (obj, k, v) => { if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return; obj[k] = v; n++; };
  const nota10 = v => v == null ? null : Math.min(10, Math.max(1, Math.round(v * 2) / 2));
  poner(it, 'titulo', r.plato);
  poner(it, 'puntaje', nota10(r.puntaje));
  if (r.fecha && /^\d{4}-\d{2}-\d{2}$/.test(r.fecha)) poner(it, 'fecha', r.fecha);
  if (r.etiquetas?.length) { it.etiquetas = [...new Set([...(it.etiquetas || []), ...r.etiquetas])]; n++; }
  if (r.notas) { it.notas = it.notas ? it.notas + '\n' + r.notas : r.notas; n++; }
  for (const k of ['lugar', 'sucursal', 'cocina', 'precio', 'precio_plato', 'personas', 'moneda', 'modalidad', 'app', 'conviene', 'volveria', 'momento', 'porcion', 'espera', 'con_quien', 'direccion', 'barrio'])
    poner(d, k, r[k]);
  for (const k of ['precio_calidad', 'atencion', 'ambiente']) poner(d, k, nota10(r[k]));
  F.iaAmigos = [];
  if (r.con_quien && NUBE) {
    const v = vincularAmigos(d.con_quien);
    if (v.ids.length) { d.con = [...new Set([...(d.con || []), ...v.ids])]; d.con_quien = v.resto || null; F.iaAmigos = v.ids; }
  }
  if (d.lugar) copiarLugarPrevio(d.lugar);
  return n;
}

// Si el lugar ya estaba cargado, copia su ubicación y tipo de comida
function copiarLugarPrevio(nombre) {
  const L2 = agruparLugares(itemsSeccion()).find(l => norm(l.nombre) === norm(nombre));
  if (!L2) return false;
  const d = F.it.datos;
  if (!d.cocina && L2.cocina) d.cocina = L2.cocina;
  // Con varias sucursales, solo si dijiste cuál
  const s = L2.sucursales.length === 1 ? L2.sucursales[0] : L2.sucursales.find(x => d.sucursal && norm(x.nombre) === norm(d.sucursal));
  if (!s) return true;
  for (const k of ['direccion', 'barrio', 'maps_url']) if (!d[k] && s[k]) d[k] = s[k];
  if (!d.sucursal && s.nombre) d.sucursal = s.nombre;
  if (d.lat == null && s.lat != null) { d.lat = s.lat; d.lng = s.lng; }
  return true;
}

// Amigos que se pueden marcar: los de mis grupos y los que ya compartieron conmigo
function amigosParaElegir() {
  if (!NUBE || !USER) return [];
  const ids = new Set();
  AM.equipos.forEach(g => g.miembros.forEach(u => ids.add(u)));
  S.otros.forEach(o => ids.add(o.user_id));
  AM.pendientes.forEach(p => ids.add(p.c.de));
  ids.delete(USER.id);
  let l = AM.perfiles.filter(p => ids.has(p.user_id));
  if (!l.length) l = AM.perfiles.filter(p => p.user_id !== USER.id);
  return l;
}
function opcionesVer(v, id = '') {
  const ops = [['grupos', '👥 Mis grupos'], ...(AM.equipos.length > 1 ? AM.equipos.map(g => ['g:' + g.id, '👥 ' + g.nombre]) : []), ['yo', '🔒 Solo yo']];
  return `<div class="chips" ${id ? `id="${id}" data-sel="${esc(v || 'yo')}"` : ''}>${ops.map(([k, t]) => `<button type="button" class="chip ${(v || 'yo') === k ? 'on' : ''}" data-ver="${esc(k)}">${esc(t)}</button>`).join('')}</div>`;
}
function bloqueConQuien(it) {
  const d = it.datos, con = d.con || [], amigos = amigosParaElegir();
  return `<div class="bloque"><h3>Con quién fuiste${NUBE && AM.equipos.length ? ' y quién la ve' : ''} <span class="opc">(opcional)</span></h3>
    ${amigos.length ? `<label class="lbl">¿Fue alguien de la app con vos? <span class="opc">Le avisamos para que ponga su reseña</span></label>
      <div class="chips" id="f-con-amigos">${amigos.map(p => `<button type="button" class="chip ${con.includes(p.user_id) ? 'on' : ''}" data-con="${esc(p.user_id)}">👤 ${esc(primerNombre(p.user_id))}</button>`).join('')}</div>` : ''}
    <label class="lbl" for="f-con">${amigos.length ? 'Otros (que no usan la app)' : 'Con quién'}</label>
    <input id="f-con" value="${esc(d.con_quien || '')}" autocomplete="off" placeholder="Ej: Juan, mis viejos">
    ${NUBE && AM.equipos.length ? `<label class="lbl">¿Quién la ve?</label>${opcionesVer(it.ver)}` : ''}
  </div>`;
}
// "fui con Vicky" → marca a Victoria si es la única amiga que coincide (Vicky/Victoria, Juanchi/Juan…)
function vincularAmigos(txt) {
  const amigos = amigosParaElegir(), ids = [], resto = [];
  const pref = (a, b) => { let k = 0; while (k < a.length && k < b.length && a[k] === b[k]) k++; return k; };
  String(txt || '').split(/,|\s+y\s+|\s+e\s+|\//i).map(x => x.trim()).filter(Boolean).forEach(tok => {
    const t = norm(tok).split(/\s+/)[0];
    const m = amigos.filter(p => { const n = norm(primerNombre(p.user_id)); return t.length >= 3 && (n === t || pref(n, t) >= 3); });
    if (m.length === 1) ids.push(m[0].user_id); else resto.push(tok);
  });
  return { ids, resto: resto.join(', ') };
}
// Avisa a los amigos marcados (menos a los que ya tienen su reseña en esta salida)
async function avisarA(it) {
  if (!NUBE) return [];
  const ya = new Set([...S.otros.filter(o => o.grupo === it.grupo).map(o => o.user_id),
    ...S.items.filter(i => i.grupo === it.grupo && i.id !== it.id).flatMap(i => i.datos?.con || [])]);
  const para = (it.datos.con || []).filter(u => u !== USER.id && !ya.has(u));
  if (!para.length) return [];
  const { error } = await sb.from('compartidos').upsert(para.map(u => ({ item_id: it.id, para: u })), { onConflict: 'item_id,para', ignoreDuplicates: true });
  if (error) throw error;
  return para;
}

function dibujarForm() {
  const it = F.it, d = it.datos;
  const lugaresPrevios = agruparLugares(itemsSeccion());
  const cocinas = [];
  [d.cocina, ...cocinasUsadas(), ...COCINAS_BASE].forEach(c => { if (c && c.trim() && !cocinas.some(x => norm(x) === norm(c))) cocinas.push(c.trim()); });
  abrirHoja(`
    <div class="hoja-top"><button class="link" data-acc="cancelar">Cancelar</button><h2>${F.esNuevo ? 'Nueva comida' : 'Editar'}</h2>
      <button class="link" data-acc="guardar">Guardar</button></div>

    ${NUBE ? `<div class="bloque ia"><h3>✨ Completar con IA <span class="opc">(o cargalo a mano abajo)</span></h3>
      <div class="ia-caja" id="ia-caja">
        <textarea id="ia-texto" rows="2" placeholder="Contá cómo fue: qué comiste, dónde, cuánto pagaste, qué puntaje le das… o tocá el micrófono">${esc(IA.texto)}</textarea>
        <div class="ia-acciones">
          <button type="button" class="ia-mic" id="ia-mic" data-acc="ia-mic" aria-label="Dictar">${ICO_MIC}</button>
          <button type="button" class="ia-enviar" id="ia-enviar" data-acc="ia-completar" aria-label="Completar ficha">${ICO_ENVIAR}</button>
        </div>
      </div>
      <div class="small ia-estado" id="ia-estado">${IA.mensaje || ''}</div>
    </div>` : ''}

    <div class="bloque"><h3>Fotos <span class="opc">(opcional)</span></h3>
      <div class="fotos" id="f-fotos"></div>
      <input type="file" id="f-file" accept="image/*" multiple class="hidden">
    </div>

    <div class="bloque"><h3>Qué comiste</h3>
      <label class="lbl" for="f-titulo">Plato</label>
      <input id="f-titulo" value="${esc(it.titulo)}" placeholder="Ej: Hamburguesa doble con cheddar" autocomplete="off">
      ${chipsMismoPlato(it)}
      <div class="fila2"><div><label class="lbl" for="f-lugar">Lugar</label>
        <input id="f-lugar" value="${esc(d.lugar || '')}" placeholder="Ej: Sushi Club" list="dl-lugares" autocomplete="off"></div>
        <div><label class="lbl" for="f-sucursal">Sucursal <span class="opc">(opcional)</span></label>
        <input id="f-sucursal" value="${esc(d.sucursal || '')}" placeholder="Ej: Caballito" autocomplete="off"></div></div>
      <datalist id="dl-lugares">${lugaresPrevios.map(L2 => `<option value="${esc(L2.nombre)}">`).join('')}</datalist>
      <label class="lbl">Tipo de comida</label>
      <input id="f-cocina" value="${esc(d.cocina || '')}" placeholder="Tocá uno o escribí otro (ej: Wrap)" autocomplete="off">
      <div class="chips cocinas" id="f-cocinas">${cocinas.map(c => `<button type="button" class="chip ${norm(c) === norm(d.cocina || '') ? 'on' : ''}" data-cocina="${esc(c)}">${emojiCocina(c)}${esc(c)}</button>`).join('')}</div>
    </div>

    <div class="bloque"><h3>Puntaje</h3>
      <div class="puntaje-grande"><input type="range" id="f-puntaje" min="1" max="10" step="0.5" value="${it.puntaje ?? 7}">
        <span class="nota ${claseNota(it.puntaje)}" id="f-puntaje-v">${fmtNota(it.puntaje)}</span></div>
      <div class="small muted" id="f-puntaje-ayuda">${it.puntaje == null ? 'Mové la barra para puntuar (1 a 10).' : ''}</div>
      ${escala('precio_calidad', 'Precio / calidad', d.precio_calidad)}
    </div>

    <div class="bloque"><h3>Precio <span class="opc">(opcional)</span></h3>
      <label class="lbl" for="f-plato">Mi plato</label>
      <input id="f-plato" type="number" inputmode="decimal" min="0" value="${d.precio_plato ?? ''}" placeholder="Lo que salió lo tuyo">
      <div class="fila2">
        <div><label class="lbl" for="f-precio">Cuenta total (con todo)</label><input id="f-precio" type="number" inputmode="decimal" min="0" value="${d.precio ?? ''}" placeholder="0"></div>
        <div><label class="lbl" for="f-personas">Entre cuántos</label><input id="f-personas" type="number" inputmode="numeric" min="1" value="${d.personas || 1}"></div>
      </div>
      <div class="small muted">${F.cuentaDe ? `👥 La cuenta la cargó ${esc(primerNombre(F.cuentaDe))}. Si está mal, corregila.` : 'Bebida, postre y propina incluidos. Es una sola por salida: al que vino con vos le aparece cargada.'}</div>
      <div class="fila2"><div><label class="lbl" for="f-moneda">Moneda</label>
        <select id="f-moneda">${['ARS', 'USD', 'EUR', 'BRL', 'CLP', 'UYU'].map(m => `<option ${d.moneda === m ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
        <div><label class="lbl" for="f-fecha">Fecha</label><input id="f-fecha" type="date" value="${esc(it.fecha || '')}"></div></div>
    </div>

    <div class="bloque"><h3>Cómo fue</h3>
      ${chipsUna('modalidad', MODALIDADES, d.modalidad)}
      <div id="f-app-wrap" class="${d.modalidad === 'delivery' ? '' : 'hidden'}"><label class="lbl">Por dónde pediste</label>${chipsUna('app', APPS, d.app)}</div>
      <label class="lbl">¿Qué conviene con este lugar?</label>${chipsUna('conviene', CONVIENE, d.conviene)}
      <label class="lbl">¿Volverías?</label>${chipsUna('volveria', VOLVERIA, d.volveria)}
    </div>

    <div class="bloque"><h3>Ubicación <span class="opc">(opcional)</span></h3>
      <div class="btns"><button type="button" class="btn" data-acc="aca">📍 Estoy acá</button></div>
      <label class="lbl" for="f-buscar-geo">Buscar lugar o dirección</label>
      <div class="barra"><input id="f-buscar-geo" placeholder="Ej: Av. Corrientes 1234, CABA" autocomplete="off">
        <button type="button" class="btn" data-acc="buscar-geo">Buscar</button></div>
      <div class="geo-res" id="f-geo-res"></div>
      <label class="lbl" for="f-direccion">Dirección</label><input id="f-direccion" value="${esc(d.direccion || '')}" autocomplete="off">
      <div class="fila2"><div><label class="lbl" for="f-barrio">Barrio / ciudad</label><input id="f-barrio" value="${esc(d.barrio || '')}" autocomplete="off"></div>
        <div><label class="lbl" for="f-maps">Link de Google Maps</label><input id="f-maps" value="${esc(d.maps_url || '')}" placeholder="Pegalo acá" autocomplete="off"></div></div>
      <div id="f-ubic-ok" class="ubic-ok"></div>
      <div id="f-mapa" class="mini-mapa hidden"></div>
    </div>

    <div class="bloque"><h3>Más detalles <span class="opc">(todo opcional)</span></h3>
      <label class="lbl">Momento</label>${chipsUna('momento', MOMENTOS, d.momento)}
      ${escala('atencion', 'Atención', d.atencion)}
      ${escala('ambiente', 'Ambiente', d.ambiente)}
      <label class="lbl">Porción</label>${chipsUna('porcion', PORCIONES, d.porcion)}
      <div class="fila2">
        <div><label class="lbl" for="f-espera">Espera (minutos)</label><input id="f-espera" type="number" inputmode="numeric" min="0" value="${d.espera ?? ''}"></div>
      </div>
      <label class="lbl" for="f-etiquetas">Etiquetas <span class="opc">(separadas por coma)</span></label>
      <input id="f-etiquetas" value="${esc((it.etiquetas || []).join(', '))}" placeholder="Ej: sin TACC, picante, para ir con amigos" autocomplete="off">
      <label class="lbl" for="f-notas">Notas</label>
      <textarea id="f-notas" placeholder="Lo que quieras recordar: qué pedir, qué evitar, detalles…">${esc(it.notas || '')}</textarea>
    </div>

    ${bloqueConQuien(it)}

    <button class="btn-primary" data-acc="guardar">Guardar</button>`);
  dibujarFotosForm();
  actualizarUbicForm();
  if (NUBE) { iaAjustarAlto(); iaPintar(); }
}

async function dibujarFotosForm() {
  const it = F.it;
  const viejas = (it.fotos || []).map(k => ({ k, img: `<img data-foto="${esc(fotoChica(k))}" alt="">` }));
  const nuevas = F.nuevas.map(n => ({ k: n.key, img: `<img src="${n.preview}" alt="">` }));
  $('f-fotos').innerHTML = [...viejas, ...nuevas].map(f => `<div class="foto">${f.img}<button type="button" class="quitar" data-quitar-foto="${esc(f.k)}" aria-label="Quitar foto">✕</button></div>`).join('')
    + `<button type="button" class="foto agregar" data-acc="foto"><div><span>📷</span>Agregar</div></button>`;
  hidratarFotos($('f-fotos'));
}

// Copia lo escrito en el formulario a F.it
function leerForm() {
  const it = F.it, d = it.datos;
  it.titulo = $('f-titulo').value.trim();
  d.lugar = $('f-lugar').value.trim();
  d.cocina = $('f-cocina').value.trim();
  d.precio = num($('f-precio').value);
  d.precio_plato = num($('f-plato').value);
  d.sucursal = $('f-sucursal').value.trim() || null;
  d.personas = Math.max(1, parseInt($('f-personas').value) || 1);
  d.moneda = $('f-moneda').value;
  it.fecha = $('f-fecha').value || null;
  d.direccion = $('f-direccion').value.trim();
  d.barrio = $('f-barrio').value.trim();
  d.maps_url = $('f-maps').value.trim();
  d.espera = num($('f-espera').value);
  d.con_quien = $('f-con').value.trim();
  it.etiquetas = $('f-etiquetas').value.split(',').map(s => s.trim()).filter(Boolean);
  it.notas = $('f-notas').value.trim();
  for (const k of Object.keys(d)) if (d[k] === '' || d[k] == null) delete d[k];
}

async function guardarForm() {
  leerForm();
  const it = F.it;
  if (!it.titulo) { toast('Poné qué comiste'); $('f-titulo').focus(); return; }
  if (it.puntaje == null) { toast('Falta el puntaje'); $('f-puntaje').scrollIntoView({ block: 'center' }); return; }
  const btns = document.querySelectorAll('[data-acc=guardar]'); btns.forEach(b => b.disabled = true);
  try {
    for (const n of F.nuevas) { await store.subirFoto(n.key, n.grande, n.chica); it.fotos.push(n.key); }
    if (F.esNuevo) it.creado = new Date().toISOString();
    await store.guardar(it);
    await store.borrarFotos(F.quitadas);
    if (F.compartido) await responderCompartido(F.compartido, 'hecho');
    let avisados = [];
    try { avisados = await avisarA(it); } catch (e) { toast('Se guardó, pero no se pudo avisar a tus amigos', 4000); }
    const i = S.items.findIndex(x => x.id === it.id);
    if (i >= 0) S.items[i] = it; else S.items.push(it);
    F.nuevas.forEach(n => URL.revokeObjectURL(n.preview));
    const eraNuevo = F.esNuevo;
    cerrarHoja(); render();
    toast((eraNuevo ? '¡Guardada!' : 'Cambios guardados') + (avisados.length ? ` Le avisamos a ${avisados.map(primerNombre).join(' y ')}.` : ''), 3500);
  } catch (e) {
    btns.forEach(b => b.disabled = false);
    toast(navigator.onLine ? 'No se pudo guardar: ' + (e.message || e) : 'Sin conexión: probá de nuevo cuando tengas internet', 4000);
  }
}

// ---------- Ubicación ----------
function parsearLinkMaps(u) {
  if (!u) return null;
  let m = u.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || u.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || u.match(/[?&](?:q|query|ll|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/);
  return m ? { lat: +m[1], lng: +m[2] } : null;
}

const esLinkCorto = u => /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test((u || '').trim());
// Los links de "Compartir" del celu son cortos y no traen la ubicación: el servidor los abre y la saca de ahí
async function resolverLinkCorto(u) {
  const ok = $('f-ubic-ok'); if (ok) ok.innerHTML = '<span class="small muted">Leyendo el link de Google Maps…</span>';
  try {
    const fd = new FormData(); fd.append('link_maps', u);
    const res = await iaLlamar(fd);
    if (!F || $('f-maps').value.trim() !== u) return;
    const p = parsearLinkMaps(res.url || '');
    if (!p) throw new Error('El link no trae la ubicación.');
    let info = null;
    try { info = await nominatim(`reverse?lat=${p.lat}&lon=${p.lng}&zoom=18`); } catch (e) {}
    if (!F) return;
    const nombre = decodeURIComponent((res.url.match(/\/maps\/place\/([^/@]+)/) || [])[1] || '').replace(/\+/g, ' ');
    if (nombre && !$('f-lugar').value.trim()) $('f-lugar').value = nombre;
    ponerUbicacion(p.lat, p.lng, info);
    toast('Ubicación sacada del link');
  } catch (e) { if (ok) ok.innerHTML = '<span class="small muted">⚠️ No pude leer ese link: ' + esc(e.message || e) + '</span>'; }
}

function usarPuntoFoto(p, aviso) {
  F.fotoGeo = p;
  if (F.it.datos.lat == null && F.it.datos.modalidad !== 'delivery') { ponerUbicacion(p.lat, p.lng, null); F.ubicDeFoto = true; }
  if (F.ubicDeFoto && $('f-lugar').value.trim()) autoLugar(); else toast(aviso, 3500);
}

// Busca el lugar en el mapa y, si está claro cuál es, lo elige solo (sin otra llamada a la IA)
async function autoLugar() {
  const d = F.it.datos, lugar = $('f-lugar').value.trim();
  if (!lugar) return;
  const pista = [$('f-direccion').value.trim(), $('f-barrio').value.trim()].filter(Boolean).join(' ');
  $('f-buscar-geo').value = [lugar, pista].filter(Boolean).join(' ');
  await buscarGeo();
  const caja = $('f-geo-res'); if (!caja || !F) return;
  const res = F.geoRes || [];
  const delivery = d.modalidad === 'delivery', casa = miCasa();
  const junto = v => norm(v).replace(/[^a-z0-9]/g, ''), coincide = x => { const a = junto(x.name), b = junto(lugar); return a && b && (a.includes(b) || b.includes(a)); };
  let i = -1, porque = '';
  if (delivery) {
    if (casa && res[0] && res[0]._km < 15) { i = 0; porque = `la sucursal más cercana a tu casa (a ${fmtKm(res[0]._km)})`; }
  } else if (F.fotoGeo) {
    // La lista ya viene ordenada por distancia a donde sacaste la foto
    i = res.findIndex(x => x._km < 0.3 && coincide(x));
    if (i < 0) i = res.findIndex(x => x._km < 0.08);
    if (i >= 0) porque = 'donde sacaste la foto';
  } else if (pista && res.length) {
    i = res.findIndex(x => x._rank === 0);
    if (i >= 0) porque = 'por lo que dijiste';
  } else {
    const m = res.filter(coincide);
    if (m.length === 1) { i = res.indexOf(m[0]); porque = 'el único que encontré'; }
  }
  if (i >= 0) {
    const r = res[i];
    elegirGeo(i);
    F.ubicDeFoto = false;
    const txt = `📍 Puse <b>${esc(r.name || '')}</b> — ${esc(r.display_name || '')} (${porque}).`;
    $('f-geo-res').innerHTML = `<span class="small muted">${txt} Si no es ese, buscá otro acá.</span>`;
    if (IA.mensaje) { IA.mensaje += '<br>' + txt; iaEstado(IA.mensaje); }
    return;
  }
  if (delivery && F.ubicDeFoto) { d.lat = d.lng = null; F.ubicDeFoto = false; actualizarUbicForm(); }   // la foto era de tu casa
  if (res.length) caja.insertAdjacentHTML('afterbegin', '<span class="small muted">¿Es alguno de estos? Tocalo para guardar la ubicación.</span>');
  if (delivery && !casa) caja.insertAdjacentHTML('beforeend', '<span class="small muted">Tip: cargá tu casa en el menú ⋯ → 🏠 Mi casa y en delivery elijo sola la sucursal más cercana.</span>');
}

// Ubicación GPS guardada dentro de la foto (si el celular la dejó). Se lee del archivo original, antes de achicarlo.
async function metaDeFoto(file) {
  try {
    const b = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
    if (b.getUint16(0) !== 0xFFD8) return null;
    let o = 2;
    while (o + 10 < b.byteLength) {
      const m = b.getUint16(o), len = b.getUint16(o + 2);
      if (m === 0xFFE1 && b.getUint32(o + 4) === 0x45786966) return leerExif(b, o + 10);
      if ((m & 0xFF00) !== 0xFF00 || m === 0xFFDA) return {};
      o += 2 + len;
    }
  } catch (e) {}
  return {};
}
function leerExif(b, t) {
  const le = b.getUint16(t) === 0x4949;
  const u16 = p => b.getUint16(t + p, le), u32 = p => b.getUint32(t + p, le);
  const tags = ifd => { const n = u16(ifd), r = {}; for (let k = 0; k < n; k++) { const e = ifd + 2 + k * 12; r[u16(e)] = e; } return r; };
  const ifd0 = tags(u32(4)), out = {};
  // Hora en que se sacó (DateTimeOriginal, hora local del celular)
  try {
    const ex = ifd0[0x8769] ? tags(u32(ifd0[0x8769] + 8)) : {};
    const e = ex[0x9003] || ifd0[0x0132];
    if (e) {
      const off = u32(e + 8); let txt = '';
      for (let k = 0; k < 19; k++) txt += String.fromCharCode(b.getUint8(t + off + k));
      const m = txt.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
      if (m) out.cuando = new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
    }
  } catch (e) {}
  // Ubicación GPS
  try {
    if (ifd0[0x8825]) {
      const g = tags(u32(ifd0[0x8825] + 8));
      if (g[2] && g[4]) {
        const grados = e => { const off = u32(e + 8); const v = k => u32(off + k * 8) / (u32(off + k * 8 + 4) || 1); return v(0) + v(1) / 60 + v(2) / 3600; };
        const ref = e => String.fromCharCode(b.getUint8(t + e + 8));
        let lat = grados(g[2]), lng = grados(g[4]);
        if (g[1] && ref(g[1]) === 'S') lat = -lat;
        if (g[3] && ref(g[3]) === 'W') lng = -lng;
        if (lat && lng && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) out.gps = { lat, lng };
      }
    }
  } catch (e) {}
  return out;
}

function elegirGeo(i) {
  const r = F.geoRes[i]; if (!r) return;
  $('f-geo-res').innerHTML = '';
  if (r.name) {   // el nombre bien escrito de Maps reemplaza lo que tipeaste, separado en marca y sucursal
    const { marca, sucursal } = separarMarca(r.name, F.geoRes.map(x => x.name));
    $('f-lugar').value = marca;
    $('f-sucursal').value = sucursal || (F.it.datos.sucursal && norm(F.it.datos.lugar) === norm(marca) ? $('f-sucursal').value : '');
  }
  $('f-direccion').value = direccionDe(r.address) || r.display_name;
  $('f-barrio').value = barrioDe(r.address) || $('f-barrio').value;
  if (r.maps_url) $('f-maps').value = r.maps_url;
  ponerUbicacion(r.lat, r.lon, null);
  // La web del local (para el logo): una sola consulta por lugar
  const d = F.it.datos;
  if (r.place_id && r.place_id !== d.place_id) {
    d.place_id = r.place_id; delete d.web;
    const yo = F;
    webDeLugar(r.place_id).then(w => { if (F === yo && d.place_id === r.place_id && w != null) d.web = w; });
  } else if (!r.place_id) { delete d.place_id; delete d.web; }
}
async function webDeLugar(placeId) {
  try { const fd = new FormData(); fd.append('web_lugar', placeId); const r = await iaLlamar(fd); return r.web ?? null; }
  catch (e) { return null; }
}
// Logo del local a partir de su web (el ícono que usa la página). Redes y apps de delivery no cuentan.
const NO_LOGO = /(^|\.)(instagram|facebook|fb|linktr|linktree|wa|whatsapp|pedidosya|rappi|google|goo|tiktok|twitter|x|youtube|mercadopago|ubereats|bit|beacons|carta|menu)\.[a-z.]+$/;
function logoDe(web) {
  try {
    const h = new URL(web).hostname.replace(/^www\./, '');
    if (!h || NO_LOGO.test(h) || /^(carta|menu)\./.test(h)) return null;
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(h)}&sz=128`;
  } catch (e) { return null; }
}
// Si Google no tiene ícono devuelve uno genérico de 16 px: en ese caso no se muestra
function logoListo(img) { if (img.naturalWidth < 32) img.closest('.logo-box')?.classList.add('sin-logo'); else img.closest('.logo-box')?.classList.add('con-logo'); }
function imgLogo(web, cls = 'logo') {
  const u = web && logoDe(web);
  return u ? `<img class="${cls}" src="${esc(u)}" alt="" referrerpolicy="no-referrer" onload="logoListo(this)" onerror="this.closest('.logo-box')?.classList.add('sin-logo')">` : '';
}

// Una vez por carga: busca la web de hasta 12 lugares tuyos que todavía no la tienen (cargados antes de esto)
let LOGOS_BUSCADOS = false;
async function completarLogos() {
  if (!NUBE || LOGOS_BUSCADOS || !USER) return; LOGOS_BUSCADOS = true;
  const pend = agruparLugares(itemsSeccion()).filter(L => L.lat != null && !L.items.some(i => i.datos && 'web' in i.datos)).slice(0, 12);
  let cambio = false;
  for (const L of pend) {
    try {
      const res = await buscarGoogle(L.nombre, { lat: L.lat, lng: L.lng });
      const junto = v => norm(v).replace(/[^a-z0-9]/g, '');
      const r = res.find(x => x.place_id && distKm({ lat: L.lat, lng: L.lng }, { lat: x.lat, lng: x.lon }) < 0.3 && (junto(x.name).includes(junto(L.nombre)) || junto(L.nombre).includes(junto(x.name))));
      const web = r ? await webDeLugar(r.place_id) : '';
      if (web == null) continue;
      for (const it of L.items.filter(esMio)) {
        it.datos = { ...it.datos, web, ...(r ? { place_id: r.place_id } : {}) };
        await store.guardar(it);
      }
      if (web) cambio = true;
    } catch (e) { /* lo intenta en otra carga */ }
  }
  if (cambio) render();
}
function marcarCocina() {
  const v = norm($('f-cocina')?.value || '');
  document.querySelectorAll('#f-cocinas .chip').forEach(c => c.classList.toggle('on', norm(c.dataset.cocina) === v));
}

// ---------- Mi casa (para buscar la sucursal más cercana cuando pedís delivery) ----------
function miCasa() {
  const m = USER?.user_metadata?.casa;
  if (m?.lat != null) return m;
  try { return JSON.parse(localStorage.getItem('rk.casa') || 'null'); } catch (e) { return null; }
}
async function guardarCasa(casa) {
  try { localStorage.setItem('rk.casa', JSON.stringify(casa)); } catch (e) {}
  if (NUBE && sb) {
    const { data, error } = await sb.auth.updateUser({ data: { casa } });
    if (!error && data?.user) USER = data.user;
  }
}
async function configurarCasa() {
  const actual = miCasa();
  const txt = prompt(`Tu casa${actual ? ' (ahora: ' + actual.texto + ')' : ''}\n\nEscribí tu dirección o una esquina cerca (ej: Av. Rivadavia y Acoyte, Caballito).\nDejalo vacío para usar tu ubicación actual. Escribí "borrar" para quitarla.`, '');
  if (txt === null) return;
  if (txt.trim().toLowerCase() === 'borrar') { await guardarCasa(null); try { localStorage.removeItem('rk.casa'); } catch (e) {} toast('Casa borrada'); return; }
  if (!txt.trim()) {
    if (!navigator.geolocation) { toast('Este dispositivo no da la ubicación'); return; }
    toast('Buscando tu ubicación…', 8000);
    navigator.geolocation.getCurrentPosition(async p => {
      await guardarCasa({ texto: 'Mi ubicación del ' + fmtFecha(hoyISO()), lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5) });
      toast('🏠 Casa guardada');
    }, () => toast('No se pudo obtener la ubicación'), { enableHighAccuracy: true, timeout: 15000 });
    return;
  }
  toast('Buscando…');
  try {
    const q = encodeURIComponent(txt.trim().replace(/\s+y\s+/i, ' & '));
    let r = await nominatim(`search?q=${q}&limit=1&countrycodes=ar`);
    if (!r.length) r = await nominatim(`search?q=${encodeURIComponent(txt.trim())}&limit=1&countrycodes=ar`);
    if (!r.length) { toast('No encontré esa dirección. Probá con calle y altura, o el barrio.'); return; }
    if (!confirm('¿Es acá?\n\n' + r[0].display_name)) return;
    await guardarCasa({ texto: txt.trim(), lat: +(+r[0].lat).toFixed(5), lng: +(+r[0].lon).toFixed(5) });
    toast('🏠 Casa guardada');
  } catch (e) { toast('No se pudo buscar (¿sin conexión?)'); }
}

function actualizarUbicForm() {
  const d = F.it.datos;
  const tiene = d.lat != null && d.lng != null;
  $('f-ubic-ok').innerHTML = tiene ? '✓ Ubicación guardada en el mapa. Podés mover el pin o tocar el mapa para ajustarla. <button type="button" class="link small" data-acc="quitar-geo">Quitar</button>' : '';
  $('f-mapa').classList.toggle('hidden', !tiene);
  if (!tiene || !window.L) return;
  setTimeout(() => {
    if (!MINI) {
      MINI = L.map('f-mapa', { attributionControl: false }).setView([d.lat, d.lng], 16);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(MINI);
      MINI._pin = L.marker([d.lat, d.lng], { draggable: true }).addTo(MINI);
      MINI._pin.on('dragend', e => { const p = e.target.getLatLng(); F.it.datos.lat = +p.lat.toFixed(6); F.it.datos.lng = +p.lng.toFixed(6); });
      MINI.on('click', e => { MINI._pin.setLatLng(e.latlng); F.it.datos.lat = +e.latlng.lat.toFixed(6); F.it.datos.lng = +e.latlng.lng.toFixed(6); });
    } else { MINI.invalidateSize(); MINI.setView([d.lat, d.lng], 16); MINI._pin.setLatLng([d.lat, d.lng]); }
  }, 40);
}

const barrioDe = a => a ? (a.suburb || a.neighbourhood || a.city_district || a.town || a.village || a.city || '') : '';
const direccionDe = a => a ? [[a.road, a.house_number].filter(Boolean).join(' '), a.city || a.town || a.village || a.state].filter(Boolean).join(', ') : '';
async function nominatim(path) {
  const r = await fetch('https://nominatim.openstreetmap.org/' + path + '&format=jsonv2&addressdetails=1&accept-language=es');
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

function ponerUbicacion(lat, lng, info) {
  const d = F.it.datos;
  d.lat = +(+lat).toFixed(6); d.lng = +(+lng).toFixed(6);
  if (info) {
    const a = info.address;
    if (!$('f-direccion').value.trim()) $('f-direccion').value = direccionDe(a) || info.display_name || '';
    if (!$('f-barrio').value.trim()) $('f-barrio').value = barrioDe(a);
    // Si es un local (restaurante, bar, etc.) y no escribiste el nombre, lo completa
    if (info.name && !$('f-lugar').value.trim() && ['amenity', 'shop', 'tourism', 'leisure'].includes(info.category)) $('f-lugar').value = info.name;
  }
  actualizarUbicForm();
}

function estoyAca() {
  if (!navigator.geolocation) { toast('Este dispositivo no da la ubicación'); return; }
  toast('Buscando tu ubicación…', 8000);
  navigator.geolocation.getCurrentPosition(async p => {
    const { latitude: lat, longitude: lng } = p.coords;
    F.posicion = { lat, lng };
    guardarPosicion(F.posicion);
    let info = null;
    try { info = await nominatim(`reverse?lat=${lat}&lon=${lng}&zoom=18`); } catch (e) {}
    if (!F) return;
    ponerUbicacion(lat, lng, info);
    toast('Ubicación agregada');
  }, err => toast(err.code === 1 ? 'No diste permiso de ubicación' : 'No se pudo obtener la ubicación'), { enableHighAccuracy: true, timeout: 15000 });
}

// ---- Búsqueda de lugares: primero cerca tuyo, después en Argentina, ordenado por distancia ----
const BA = { lat: -34.6037, lng: -58.3816 }; // si no hay nada mejor, Buenos Aires
function distKm(a, b) {
  const R = 6371, rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const fmtKm = km => km < 1 ? Math.round(km * 1000 / 50) * 50 + ' m' : (km < 10 ? km.toFixed(1).replace('.', ',') : Math.round(km)) + ' km';
function guardarPosicion(p) { try { localStorage.setItem('rk.pos', JSON.stringify({ lat: p.lat, lng: p.lng, t: Date.now() })); } catch (e) {} }
// La ubicación del celu, solo si ya diste permiso antes (no muestra ningún cartel)
async function posicionSilenciosa() {
  try {
    if (!navigator.geolocation || !navigator.permissions) return null;
    const st = await navigator.permissions.query({ name: 'geolocation' });
    if (st.state !== 'granted') return null;
    return await new Promise(res => navigator.geolocation.getCurrentPosition(
      x => res({ lat: x.coords.latitude, lng: x.coords.longitude }), () => res(null), { timeout: 4000, maximumAge: 600000 }));
  } catch (e) { return null; }
}
// Punto de referencia: tu ubicación, la de esta ficha, la última conocida o tus lugares ya cargados
async function puntoReferencia() {
  const casa = miCasa();
  if (casa && F.it.datos.modalidad === 'delivery') return casa;
  if (F.fotoGeo && F.it.datos.modalidad !== 'delivery') return F.fotoGeo;
  if (F.posicion) return F.posicion;
  if (F.it.datos.lat != null) return { lat: F.it.datos.lat, lng: F.it.datos.lng };
  const ahora = await posicionSilenciosa();
  if (ahora) { F.posicion = ahora; guardarPosicion(ahora); return ahora; }
  try { const g = JSON.parse(localStorage.getItem('rk.pos') || 'null'); if (g && Date.now() - g.t < 30 * 864e5) return g; } catch (e) {}
  const conGeo = itemsSeccion().filter(i => i.datos?.lat != null);
  if (conGeo.length) return { lat: conGeo.reduce((s, i) => s + i.datos.lat, 0) / conGeo.length, lng: conGeo.reduce((s, i) => s + i.datos.lng, 0) / conGeo.length };
  return BA;
}

async function buscarGoogle(q, p) {
  try {
    const fd = new FormData();
    fd.append('buscar_lugar', q); fd.append('lat', p.lat); fd.append('lng', p.lng);
    const res = await iaLlamar(fd);
    return (res.lugares || []).map((l, i) => ({ _rank: i, place_id: l.id || null, name: l.nombre, display_name: l.direccion, lat: l.lat, lon: l.lng, address: null, maps_url: l.maps_url, google: true }));
  } catch (e) { return []; }
}

async function buscarGeo() {
  const q = $('f-buscar-geo').value.trim() || [$('f-lugar').value, $('f-barrio').value].filter(Boolean).join(' ');
  if (!q) { toast('Escribí un lugar o dirección'); return; }
  $('f-geo-res').innerHTML = `<span class="small muted">${F.it.datos.modalidad === 'delivery' && miCasa() ? 'Buscando cerca de tu casa…' : 'Buscando cerca tuyo…'}</span>`;
  try {
    const p = await puntoReferencia();
    const caja = km => { const dLat = km / 111, dLng = km / (111 * Math.cos(p.lat * Math.PI / 180)); return `${p.lng - dLng},${p.lat + dLat},${p.lng + dLng},${p.lat - dLat}`; };
    const qq = encodeURIComponent(q);
    // Primero Google (tiene todos los locales); si no hay clave, se pasó del tope o falla, el mapa gratuito
    let res = NUBE ? await buscarGoogle(q, p) : [];
    // Mapa gratuito: 1) a menos de ~30 km  2) hasta ~150 km  3) cualquier lugar de Argentina (y si no, del mundo)
    if (!res.length) res = await nominatim(`search?q=${qq}&limit=10&countrycodes=ar&bounded=1&viewbox=${caja(30)}`);
    if (!res.length) res = await nominatim(`search?q=${qq}&limit=10&countrycodes=ar&bounded=1&viewbox=${caja(150)}`);
    if (!res.length) res = await nominatim(`search?q=${qq}&limit=10&countrycodes=ar&viewbox=${caja(30)}`);
    if (!res.length) res = await nominatim(`search?q=${qq}&limit=6&viewbox=${caja(30)}`);
    if (!F) return;
    res.forEach(r => r._km = distKm(p, { lat: +r.lat, lng: +r.lon }));
    res.sort((a, b) => a._km - b._km);
    F.geoRes = res.slice(0, 6);
    $('f-geo-res').innerHTML = F.geoRes.length ? F.geoRes.map((r, i) => `<button type="button" data-geo="${i}"><b>${esc(r.name || direccionDe(r.address) || r.display_name.split(',')[0])}</b>
      <span class="small muted">a ${fmtKm(r._km)} · ${esc(r.display_name)}</span></button>`).join('')
      : '<span class="small muted">No encontré nada en el mapa gratuito.</span>';
    if (!F.geoRes[0]?.google) $('f-geo-res').insertAdjacentHTML('beforeend', `<span class="small muted geo-google">¿No está? <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}" target="_blank" rel="noopener">Buscalo en Google Maps</a>, tocá <b>Compartir → Copiar enlace</b> y pegalo abajo en "Link de Google Maps".</span>`);
  } catch (e) { $('f-geo-res').innerHTML = '<span class="small muted">No se pudo buscar (¿sin conexión?).</span>'; }
}

// =====================================================================
//  Eventos
// =====================================================================
document.addEventListener('click', async e => {
  const t = e.target.closest('button, a, img[data-zoom]');
  if (!t) return;
  const ds = t.dataset;

  if (ds.sec) {
    const s = SECCIONES.find(x => x.id === ds.sec);
    if (!s.activa) { toast(`${s.emoji} ${s.nombre}: la armamos cuando terminemos Comidas`); return; }
    S.seccion = s.id; render(); return;
  }
  if (ds.v) { S.vista = ds.v; render(); return; }
  if (ds.mod !== undefined) { S.modalidad = ds.mod; render(); return; }
  if (ds.volv) { S.volveria = !S.volveria; render(); return; }
  if (ds.comp) { S.compartidas = !S.compartidas; render(); return; }
  if (ds.quien) { S.quien = ds.quien; render(); return; }
  if (ds.coc !== undefined) { S.cocina = norm(S.cocina) === norm(ds.coc) ? '' : ds.coc; render(); return; }
  if (ds.zoom) { $('visor-img').src = t.src; $('visor').classList.remove('hidden'); return; }
  if (t.classList.contains('pop-btn')) { e.preventDefault(); if (ds.lugar) verLugar(ds.lugar); else if (S.items.some(i => i.id === ds.id)) verItem(ds.id); else { const o = S.otros.find(i => i.id === ds.id); if (o) verSalida(o.grupo || o.id); } return; }

  // Dentro del formulario
  if (F && t.closest('#hoja')) {
    const grupo = t.closest('[data-grupo]');
    if (grupo && ds.val !== undefined) {
      const g = grupo.dataset.grupo, actual = F.it.datos[g];
      F.it.datos[g] = actual === ds.val ? null : ds.val;   // tocar de nuevo = sacar
      grupo.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c.dataset.val === F.it.datos[g]));
      if (g === 'modalidad') $('f-app-wrap').classList.toggle('hidden', F.it.datos.modalidad !== 'delivery');
      return;
    }
    if (ds.cocina !== undefined) {
      const inp = $('f-cocina');
      inp.value = norm(inp.value) === norm(ds.cocina) ? '' : ds.cocina;
      marcarCocina(); return;
    }
    if (ds.quitar) {
      F.it.datos[ds.quitar] = null;
      const w = document.querySelector(`[data-escala="${ds.quitar}"]`); w.classList.remove('set');
      const n = w.querySelector('.nota'); n.className = 'nota chica s0'; n.textContent = '–'; return;
    }
    if (ds.quitarFoto) {
      const k = ds.quitarFoto;
      if (F.it.fotos.includes(k)) { F.it.fotos = F.it.fotos.filter(x => x !== k); F.quitadas.push(k); }
      else F.nuevas = F.nuevas.filter(n => n.key !== k);
      dibujarFotosForm(); return;
    }
    if (ds.geo !== undefined) { elegirGeo(+ds.geo); return; }
  }

  switch (ds.acc) {
    case 'cerrar': cerrarHoja(); break;
    case 'cancelar': F.nuevas.forEach(n => URL.revokeObjectURL(n.preview)); cerrarHoja(); break;
    case 'guardar': guardarForm(); break;
    case 'foto': $('f-file').click(); break;
    case 'aca': estoyAca(); break;
    case 'ia-mic': iaMic(); break;
    case 'ia-completar': iaCompletar(); break;
    case 'buscar-geo': buscarGeo(); break;
    case 'quitar-geo': delete F.it.datos.lat; delete F.it.datos.lng; if (MINI) { MINI.remove(); MINI = null; } actualizarUbicForm(); break;
    case 'editar': { const it = S.items.find(i => i.id === ds.id); cerrarHoja(); abrirForm(it, false); break; }
    case 'borrar': borrarItem(ds.id); break;
    case 'compartir': elegirAmigos(ds.id); break;
    case 'compartir-ok': compartirCon(ds.id); break;
    case 'otro-plato': otroPlato(ds.id); break;
    case 'mismo-plato': {
      $('f-titulo').value = ds.t;
      t.parentElement.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === t));
      break;
    }
    case 'pend': puntuarCompartido(+ds.c); break;
    case 'pend-no': if (confirm('¿Descartar esta comida compartida?')) responderCompartido(+ds.c, 'descartado'); break;
    case 'otra': { const it = S.items.find(i => i.id === ds.id) || S.otros.find(i => i.id === ds.id); cerrarHoja(); abrirForm(nuevoItem(it), true); break; }
    case 'sumar': sumarResena(ds.g); break;
    case 'grupos': verGrupos(); break;
    case 'invitar': verInvitar(); break;
    case 'inv-ok': invitar(); break;
    case 'inv-copiar': navigator.clipboard?.writeText($('inv-res').dataset.msg).then(() => toast('Mensaje copiado'), () => toast('No se pudo copiar')); break;
    case 'inv-compartir': navigator.share({ text: $('inv-res').dataset.msg }).catch(() => {}); break;
    case 'ver-mia': verItem(ds.id); break;
    case 'gr-crear': case 'gr-sumar': case 'gr-sacar': case 'gr-salir': case 'gr-def': case 'gr-abrir': grupoAccion(ds.acc, ds); break;
  }
  if (ds.ver !== undefined) { if (F) F.it.ver = ds.ver; else t.parentElement.dataset.sel = ds.ver; t.parentElement.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === t)); return; }
  if (ds.con && F) { const c = new Set(F.it.datos.con || []); c.has(ds.con) ? c.delete(ds.con) : c.add(ds.con); F.it.datos.con = [...c]; t.classList.toggle('on', c.has(ds.con)); return; }
  if (ds.salida && t.classList.contains('item')) { if (F) return; verSalida(ds.salida); return; }
  if (ds.id && t.classList.contains('item')) { if (F) return; if (S.items.some(i => i.id === ds.id)) verItem(ds.id); else { const o = S.otros.find(i => i.id === ds.id); if (o) verSalida(o.grupo || o.id); } }
  if (ds.lugar && t.classList.contains('item')) verLugar(ds.lugar);
});

document.addEventListener('input', e => {
  const t = e.target;
  if (!F) return;
  if (t.id === 'ia-texto') iaAjustarAlto();
  if (t.id === 'f-cocina') marcarCocina();
  if (t.id === 'f-puntaje') {
    F.it.puntaje = +t.value;
    const v = $('f-puntaje-v'); v.textContent = fmtNota(F.it.puntaje); v.className = 'nota ' + claseNota(F.it.puntaje);
    $('f-puntaje-ayuda').textContent = '';
  }
  if (t.dataset.esc) {
    const n = t.dataset.esc; F.it.datos[n] = +t.value;
    const w = t.closest('.escala'); w.classList.add('set');
    const b = w.querySelector('.nota'); b.textContent = fmtNota(+t.value); b.className = 'nota chica ' + claseNota(+t.value);
  }
  if (t.id === 'f-maps') {
    const p = parsearLinkMaps(t.value);
    if (p) ponerUbicacion(p.lat, p.lng, null);
    else if (NUBE && esLinkCorto(t.value)) { clearTimeout(F.tLink); F.tLink = setTimeout(() => resolverLinkCorto(t.value.trim()), 400); }
  }
});
// Un toque en la barra (sin arrastrar) también cuenta como puntaje
document.addEventListener('change', e => { if (F && e.target.id === 'f-puntaje' && F.it.puntaje == null) e.target.dispatchEvent(new Event('input', { bubbles: true })); });
document.addEventListener('pointerup', e => {
  const t = e.target;
  if (!F || !(t instanceof HTMLInputElement) || t.type !== 'range') return;
  setTimeout(() => t.dispatchEvent(new Event('input', { bubbles: true })), 0);
});

document.addEventListener('change', async e => {
  if (e.target.id === 'f-file' && F) {
    const files = [...e.target.files].filter(f => !f.type || f.type.startsWith('image/')); e.target.value = '';
    toast(files.length > 1 ? 'Preparando fotos…' : 'Preparando foto…');
    let gps = null, cuando = null;
    for (const f of files) {
      if (!F.fotoGeo && !gps) { const m = await metaDeFoto(f); gps = m.gps || null; cuando = cuando || m.cuando || null; }
      try {
        const { grande, chica } = await prepararFoto(f);
        if (!F) return;
        F.nuevas.push({ key: store.nuevaClave(F.it.id), grande, chica, preview: URL.createObjectURL(chica) });
      } catch (err) { toast('No se pudo leer una de las fotos'); }
    }
    dibujarFotosForm();
    if (F && !F.fotoGeo) {
      const sinLugar = F.it.datos.lat == null && F.it.datos.modalidad !== 'delivery';
      const reciente = cuando && Math.abs(Date.now() - cuando) < 15 * 60e3;   // sacada hace menos de 15 minutos
      if (gps) usarPuntoFoto(gps, '📷 La foto tiene ubicación: la marqué en el mapa');
      else if (sinLugar && reciente && navigator.geolocation) {
        // El celular le borró la ubicación a la foto, pero la sacaste hace poco: seguramente seguís ahí
        navigator.geolocation.getCurrentPosition(
          x => { if (F && !F.fotoGeo) { const p = { lat: x.coords.latitude, lng: x.coords.longitude }; guardarPosicion(p); usarPuntoFoto(p, '📍 La foto es de hace menos de 15 min: usé tu ubicación actual'); } },
          () => toast('La foto no trae ubicación. Tocá "Estoy acá" o buscá el lugar.', 4000),
          { enableHighAccuracy: true, timeout: 10000, maximumAge: 300000 });
      } else if (sinLugar) toast('La foto no trae ubicación (el celular se la saca). Tocá "Estoy acá" o buscá el lugar.', 4000);
    }
  }
  // Elegir un lugar ya cargado copia su ubicación y tipo de comida
  if (e.target.id === 'f-lugar' && F) {
    const L2 = agruparLugares(itemsSeccion()).find(l => norm(l.nombre) === norm(e.target.value));
    if (!L2) return;
    const d = F.it.datos;
    if (!$('f-cocina').value && L2.cocina) $('f-cocina').value = L2.cocina;
    // Con varias sucursales no adivina cuál: buscala abajo o escribí la sucursal
    const s = L2.sucursales.length === 1 ? L2.sucursales[0] : null;
    if (!s) return;
    if (!$('f-sucursal').value && s.nombre) $('f-sucursal').value = s.nombre;
    if (!$('f-direccion').value && s.direccion) $('f-direccion').value = s.direccion;
    if (!$('f-barrio').value && s.barrio) $('f-barrio').value = s.barrio;
    if (!$('f-maps').value && s.maps_url) $('f-maps').value = s.maps_url;
    if (d.lat == null && s.lat != null) { d.lat = s.lat; d.lng = s.lng; actualizarUbicForm(); }
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'f-buscar-geo') { e.preventDefault(); buscarGeo(); }
  if (e.key === 'Escape') {
    if (!$('visor').classList.contains('hidden')) $('visor').classList.add('hidden');
    else if (!$('menu').classList.contains('hidden')) $('menu').classList.add('hidden');
    else if (!$('hoja').classList.contains('hidden') && !F) cerrarHoja();
  }
});

$('hoja').addEventListener('click', e => { if (e.target === $('hoja') && !F) cerrarHoja(); });
$('visor').onclick = () => $('visor').classList.add('hidden');
$('btn-nuevo').onclick = () => {
  if (!SECCIONES.find(s => s.id === S.seccion).activa) { S.seccion = 'comidas'; render(); }
  abrirForm(nuevoItem(), true);
};
$('buscar').addEventListener('input', e => { S.q = e.target.value; render(); });
$('orden').addEventListener('change', e => { S.orden = e.target.value; localStorage.setItem('rk.orden2', S.orden); render(); });

// ---------- Menú ----------
$('btn-menu').onclick = e => {
  e.stopPropagation();
  const m = $('menu');
  if (!m.classList.contains('hidden')) { m.classList.add('hidden'); return; }
  m.innerHTML = `<div class="info">${NUBE ? esc(USER?.email || '') : 'Modo local: los datos quedan solo en este navegador'}</div>
    ${NUBE ? `<button data-m="grupos">👥 Grupos y privacidad</button>` : ''}
    <button data-m="tema">🎨 Tema: ${({ claro: 'Claro', oscuro: 'Oscuro' })[localStorage.getItem('rk.tema')] || 'Automático'}</button>
    <button data-m="casa">🏠 Mi casa${miCasa() ? ' <span class="small muted">(' + esc(miCasa().texto) + ')</span>' : ''}</button>
    <button data-m="csv">📄 Exportar planilla (CSV)</button>
    <button data-m="json">💾 Descargar copia de seguridad</button>
    ${NUBE ? `<button data-m="recargar">🔄 Volver a cargar</button><button data-m="salir">🚪 Cerrar sesión</button>` : ''}`;
  m.classList.remove('hidden');
};
document.addEventListener('click', e => {
  const m = $('menu');
  if (m.classList.contains('hidden') || e.target.closest('#btn-menu')) return;
  const b = e.target.closest('#menu button');
  if (!e.target.closest('#menu') || b) m.classList.add('hidden');
  if (!b) return;
  ({ tema: cambiarTema, grupos: verGrupos, casa: configurarCasa, csv: exportarCSV, json: exportarJSON, recargar: cargar, salir })[b.dataset.m]?.();
});

// Automático → Claro → Oscuro
function cambiarTema() {
  const orden = ['', 'claro', 'oscuro'], actual = localStorage.getItem('rk.tema') || '';
  const nuevo = orden[(orden.indexOf(actual) + 1) % orden.length];
  try { nuevo ? localStorage.setItem('rk.tema', nuevo) : localStorage.removeItem('rk.tema'); } catch (e) {}
  if (nuevo) document.documentElement.dataset.tema = nuevo; else delete document.documentElement.dataset.tema;
  toast('Tema: ' + ({ claro: 'Claro', oscuro: 'Oscuro' }[nuevo] || 'Automático (según el teléfono)'));
}

function descargar(nombre, texto, tipo) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([texto], { type: tipo })); a.download = nombre; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function exportarCSV() {
  const cols = [['Fecha', i => i.fecha], ['Plato', i => i.titulo], ['Lugar', i => i.datos.lugar], ['Tipo', i => i.datos.cocina],
    ['Puntaje', i => i.puntaje], ['Precio/calidad', i => i.datos.precio_calidad], ['Plato $', i => i.datos.precio_plato], ['Cuenta', i => i.datos.precio], ['Moneda', i => i.datos.moneda],
    ['Personas', i => i.datos.personas], ['Cómo fue', i => txtDe(MODALIDADES, i.datos.modalidad)], ['App', i => i.datos.app],
    ['Conviene', i => txtDe(CONVIENE, i.datos.conviene)], ['Volvería', i => txtDe(VOLVERIA, i.datos.volveria)], ['Momento', i => i.datos.momento],
    ['Atención', i => i.datos.atencion], ['Ambiente', i => i.datos.ambiente], ['Porción', i => i.datos.porcion], ['Espera (min)', i => i.datos.espera],
    ['Con quién', i => [...(i.datos.con || []).map(quienEs), i.datos.con_quien].filter(Boolean).join(', ')], ['Dirección', i => i.datos.direccion], ['Barrio', i => i.datos.barrio], ['Lat', i => i.datos.lat], ['Lng', i => i.datos.lng],
    ['Etiquetas', i => (i.etiquetas || []).join(', ')], ['Notas', i => i.notas], ['Fotos', i => (i.fotos || []).length]];
  const celda = v => { if (v == null) return ''; const s = typeof v === 'number' ? String(v).replace('.', ',') : String(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const filas = filtrados().map(i => cols.map(([, f]) => celda(f({ ...i, datos: i.datos || {} }))).join(';'));
  descargar(`comidas-${hoyISO()}.csv`, '﻿' + [cols.map(c => c[0]).join(';'), ...filas].join('\r\n'), 'text/csv;charset=utf-8');
}
function exportarJSON() {
  descargar(`rankings-copia-${hoyISO()}.json`, JSON.stringify({ app: 'Mis Rankings', fecha: new Date().toISOString(), items: S.items.map(limpiar) }, null, 1), 'application/json');
  toast('Copia descargada (los datos, sin las fotos)');
}

// =====================================================================
//  Amigos y comidas compartidas (solo en la nube)
// =====================================================================
const AM = { perfiles: [], pendientes: [], equipos: [] };
const nombreDe = uidX => { const p = AM.perfiles.find(x => x.user_id === uidX); return p ? (p.nombre || p.email.split('@')[0]) : 'Alguien'; };
const primerNombre = uidX => nombreDe(uidX).split(' ')[0];

async function actualizarPerfil() {
  const m = USER.user_metadata || {};
  await sb.from('perfiles').upsert({ user_id: USER.id, email: USER.email || '', nombre: m.full_name || m.name || '', avatar: m.avatar_url || m.picture || '', actualizado: new Date().toISOString() });
}

async function cargarAmigos() {
  const [{ data: perfiles }, { data: grupos }, { data: miembros }] = await Promise.all([
    sb.from('perfiles').select('user_id,email,nombre,avatar'),
    sb.from('grupos_amigos').select('id,nombre,creado_por').order('creado'),
    sb.from('grupo_miembros').select('grupo_id,user_id'),
  ]);
  AM.perfiles = perfiles || [];
  AM.equipos = (grupos || []).map(g => ({ ...g, miembros: (miembros || []).filter(m => m.grupo_id === g.id).map(m => m.user_id) }))
    .filter(g => g.miembros.includes(USER.id));
  // Comidas de otros que puedo ver (las de mis grupos y las salidas compartidas)
  const otros = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await sb.from('items').select('*').neq('user_id', USER.id).eq('borrado', false).range(desde, desde + 999);
    if (error) break;
    otros.push(...data);
    if (data.length < 1000) break;
  }
  S.otros = otros;
  const { data: comps } = await sb.from('compartidos').select('*').eq('para', USER.id).eq('estado', 'pendiente').order('creado', { ascending: false });
  AM.pendientes = [];
  if (comps?.length) {
    const { data: its } = await sb.from('items').select('*').in('id', comps.map(c => c.item_id));
    AM.pendientes = comps.map(c => ({ c, it: (its || []).find(i => i.id === c.item_id) })).filter(x => x.it);
  }
  render();
}

// ---------- Mías / Amigos ----------
function renderQuien() {
  let box = $('quien');
  if (!box) { box = document.createElement('div'); box.id = 'quien'; $('resumen').before(box); }
  const hay = NUBE && S.seccion === 'comidas' && (AM.equipos.length || S.otros.length);
  if (!hay && enAmigos()) S.quien = 'mias';
  box.innerHTML = hay ? `<div class="vistas quien"><button class="${!enAmigos() ? 'on' : ''}" data-quien="mias">🙋 Mías</button>
    <button class="${enAmigos() ? 'on' : ''}" data-quien="amigos">👥 Amigos</button></div>` : '';
}

// Detalle de una salida: lo que puso cada uno
function filaResena(o) {
  const yo = esMio(o);
  return `<div class="grupo-fila"><span class="nota chica ${claseNota(o.puntaje)}">${fmtNota(o.puntaje)}</span>
    <div><b>${esc(quienEs(o.user_id))}</b> · ${esc(o.titulo)}${o.datos?.precio_calidad != null ? ` · P/C ${fmtNota(o.datos.precio_calidad)}` : ''}
    ${o.notas ? `<div class="small muted">${esc(o.notas)}</div>` : ''}
    ${yo ? `<button class="link small" data-acc="ver-mia" data-id="${esc(o.id)}">Ver / editar la mía</button>` : `<details class="resena"><summary>Ver todo lo que puso</summary>
      ${(o.fotos || []).length ? `<div class="fotos">${o.fotos.map(k => `<div class="foto"><img data-foto="${esc(fotoChica(k))}" alt=""></div>`).join('')}</div>` : ''}
      <div class="datos">${datosDe(o).filter(([k]) => k !== 'Precio / calidad').map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div>
      ${o.etiquetas?.length ? `<div class="chips">${o.etiquetas.map(t => `<span class="chip">${esc(t)}</span>`).join('')}</div>` : ''}
    </details>`}</div></div>`;
}
function verSalida(g) {
  const todos = deSalida(g); if (!todos.length) return;
  const mia = todos.find(esMio);
  const base = mia || todos[0], d = base.datos || {};
  const v = todos.map(x => x.puntaje).filter(x => x != null), prom = v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  const fotos = [...new Set(todos.flatMap(x => x.fotos || []))];
  const maps = linkMaps(d);
  abrirHoja(`
    <div class="hoja-top"><button class="link" data-acc="cerrar">Cerrar</button><h2></h2><span style="width:50px"></span></div>
    ${fotos.length ? `<div class="carrusel ${fotos.length > 1 ? 'varias' : ''}">${fotos.map(k => `<img data-foto="${esc(fotoGrande(k))}" data-zoom="1" alt="">`).join('')}</div>` : ''}
    <div class="det-cab"><div style="flex:1;min-width:0"><h2>${esc(base.titulo)}</h2>
      <div class="muted">${esc([d.lugar, d.barrio, base.fecha ? fmtFecha(base.fecha) : ''].filter(Boolean).join(' · '))}</div></div>
      <span class="nota ${claseNota(prom)}">${fmtNota(prom)}</span></div>
    <div class="bloque"><h3>👥 Notas de todos</h3>${todos.map(filaResena).join('')}</div>
    ${(d.direccion || maps) ? `<div class="bloque"><h3>Ubicación</h3>${d.direccion ? `<div>${esc(d.direccion)}</div>` : ''}
      ${maps ? `<div class="btns" style="margin-top:10px"><a class="btn" href="${esc(maps)}" target="_blank" rel="noopener">🗺️ Ver en Maps</a></div>` : ''}</div>` : ''}
    ${mia ? `<div class="btns"><button class="btn" data-acc="otro-plato" data-id="${esc(mia.id)}">🍰 Otro plato en esta salida</button></div>` : `<div class="small muted" style="margin:4px 4px 10px">¿Fuiste vos también? Sumá tu reseña: se junta con las de los demás.</div>
      <div class="btns"><button class="btn primario" data-acc="sumar" data-g="${esc(g)}">➕ Sumar mi reseña</button></div>`}`);
  hidratarFotos($('hoja-in'));
}

// Otro plato (postre, otra cosa) en la misma salida: misma fecha, lugar y cuenta
function otroPlato(id) {
  const o = S.items.find(i => i.id === id); if (!o) return;
  const d = o.datos || {};
  const it = nuevoItem(o);
  it.fecha = o.fecha || hoyISO(); it.grupo = o.grupo || o.id; it.ver = o.ver;
  Object.assign(it.datos, { modalidad: d.modalidad || 'lugar', app: d.app || null, moneda: d.moneda || 'ARS', precio: d.precio ?? null, personas: d.personas || 1,
    con: d.con, con_quien: d.con_quien, momento: d.momento });
  cerrarHoja();
  abrirForm(it, true);
  toast('Otro plato de la misma salida: ya tiene la fecha, el lugar y la cuenta.', 3500);
}

// Sumarse a una salida de un amigo: tu propia reseña con el lugar, la fecha y las fotos
// Platos que cargaron los otros en esta salida (para tocar "lo mismo")
function platosDeOtros(it) {
  if (!it.grupo) return [];
  const mios = new Set(deSalida(it.grupo).filter(x => esMio(x) && x.id !== it.id).map(x => norm(x.titulo)));
  const vistos = new Set(), res = [];
  for (const x of deSalida(it.grupo)) {
    if (esMio(x) || !x.titulo) continue;
    const k = norm(x.titulo);
    if (vistos.has(k) || mios.has(k)) continue;
    vistos.add(k); res.push(x.titulo);
  }
  return res;
}
function chipsMismoPlato(it) {
  if (!F?.esNuevo) return '';
  const ps = platosDeOtros(it); if (!ps.length) return '';
  return `<div class="small muted" style="margin-top:8px">¿Comiste lo mismo? Tocá el plato:</div>
    <div class="chips" style="margin-top:6px">${ps.map(t => `<button type="button" class="chip${norm(t) === norm(it.titulo) ? ' on' : ''}" data-acc="mismo-plato" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div>`;
}

function sumarResena(g) {
  const o = deSalida(g).find(x => !esMio(x)); if (!o) return;
  const d = o.datos || {};
  const it = nuevoItem(o);
  it.fecha = o.fecha || hoyISO();
  it.fotos = [...(o.fotos || [])];
  it.grupo = o.grupo || o.id;
  Object.assign(it.datos, { modalidad: d.modalidad || 'lugar', app: d.app || null, moneda: d.moneda || 'ARS', con: [o.user_id] });
  const ps = platosDeOtros(it);
  if (ps.length === 1) it.titulo = ps[0];
  cerrarHoja();
  abrirForm(it, true);
  toast(`Poné tu nota (y cambiá el plato si comiste otra cosa). Lo de ${primerNombre(o.user_id)} no se toca.`, 3500);
}

// ---------- Invitar amigos ----------
const URL_APP = location.origin + location.pathname.replace(/index\.html$/, '');
function mensajeInvitacion(email) {
  return `¡Te invité a Mis Rankings! Es una app para puntuar comidas y ver las reseñas de los amigos.\n\n` +
    `1. Abrí este enlace: ${URL_APP}\n2. Tocá "Entrar con Google" y elegí tu cuenta ${email}\n` +
    `3. Para tenerla como app: en Android, menú ⋮ → "Agregar a la pantalla principal"; en iPhone, abrila en Safari → Compartir → "Agregar a inicio".`;
}
function verInvitar() {
  abrirHoja(`<div class="hoja-top"><button class="link" data-acc="grupos">← Grupos</button><h2>Invitar</h2><span style="width:50px"></span></div>
    <div class="bloque"><h3>¿A quién invitás?</h3>
      <label class="lbl" for="inv-mail">Su mail de Google (Gmail)</label>
      <input id="inv-mail" type="email" inputmode="email" autocomplete="off" placeholder="nombre@gmail.com">
      <label class="lbl" for="inv-grupo">Sumarlo a un grupo</label>
      <select id="inv-grupo"><option value="">Ninguno por ahora</option>${AM.equipos.map(g => `<option value="${g.id}">👥 ${esc(g.nombre)}</option>`).join('')}</select>
      <div class="small muted" style="margin-top:10px">Le damos acceso a la app. Cuando entre por primera vez queda en el grupo que elegiste. Después te armo el mensaje con el enlace para que se lo mandes.</div>
    </div>
    <div class="btns"><button class="btn primario" data-acc="inv-ok">✉️ Invitar</button></div>
    <div id="inv-res"></div>`);
  setTimeout(() => $('inv-mail')?.focus(), 100);
}
async function invitar() {
  const email = $('inv-mail').value.trim().toLowerCase(), grupo = $('inv-grupo').value || null;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast('Escribí un mail válido'); $('inv-mail').focus(); return; }
  const { data, error } = await sb.rpc('invitar', { p_email: email, p_grupo: grupo });
  if (error) { toast('No se pudo invitar: ' + error.message, 4000); return; }
  const errores = { mail_invalido: 'Ese mail no parece válido', grupo_ajeno: 'No estás en ese grupo', tope: 'Llegaste al máximo de invitaciones', no_autorizado: 'Tu cuenta no puede invitar' };
  if (errores[data]) { toast(errores[data], 4000); return; }
  const g = AM.equipos.find(x => x.id === grupo);
  if (data === 'ya_tenia_cuenta') {
    await cargarAmigos();
    $('inv-res').innerHTML = `<div class="bloque"><b>✓ ${esc(email)} ya usa la app.</b> ${g ? `Ya está en ${esc(g.nombre)}.` : ''}</div>`;
    return;
  }
  const msg = mensajeInvitacion(email);
  $('inv-res').innerHTML = `<div class="bloque"><h3>✓ Listo, ya tiene acceso</h3>
    <div class="small muted" style="margin-bottom:8px">${g ? `Cuando entre, queda en ${esc(g.nombre)}. ` : ''}Mandale esto:</div>
    <div class="notas-txt inv-msg">${esc(msg)}</div>
    <div class="btns" style="margin-top:10px">
      <a class="btn primario" href="https://wa.me/?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">💬 Mandar por WhatsApp</a>
      <button class="btn" data-acc="inv-copiar">📋 Copiar mensaje</button>
      ${navigator.share ? `<button class="btn" data-acc="inv-compartir">↗️ Compartir</button>` : ''}
    </div></div>`;
  $('inv-res').dataset.msg = msg;
  $('inv-mail').value = '';
}

// ---------- Grupos ----------
function verDefecto() { return USER?.user_metadata?.ver_def || localStorage.getItem('rk.verDef') || 'grupos'; }
async function guardarVerDefecto(v) {
  try { localStorage.setItem('rk.verDef', v); } catch (e) {}
  const { data } = await sb.auth.updateUser({ data: { ver_def: v } });
  if (data?.user) USER = data.user;
}
function txtVer(v) {
  if (!v || v === 'yo') return '🔒 Solo yo';
  if (v === 'grupos') return '👥 Mis grupos';
  const g = AM.equipos.find(x => 'g:' + x.id === v);
  return '👥 ' + (g ? g.nombre : 'Un grupo');
}
function verGrupos() {
  const def = verDefecto();
  const privadas = S.items.filter(i => !i.ver || i.ver === 'yo').length;
  abrirHoja(`<div class="hoja-top"><button class="link" data-acc="cerrar">Cerrar</button><h2>Grupos</h2><span style="width:50px"></span></div>
    ${AM.equipos.map(g => {
      const fuera = AM.perfiles.filter(p => !g.miembros.includes(p.user_id));
      return `<div class="bloque"><h3>👥 ${esc(g.nombre)}</h3>
        ${g.miembros.map(u => `<div class="grupo-fila"><span class="av">👤</span><div>${esc(u === USER.id ? 'Vos' : nombreDe(u))}</div>
          ${g.creado_por === USER.id && u !== USER.id ? `<button class="link small" data-acc="gr-sacar" data-g="${g.id}" data-u="${u}">Sacar</button>` : ''}</div>`).join('')}
        <div class="btns" style="margin-top:8px">
          ${fuera.length ? `<select id="gr-sumar-${g.id}"><option value="">Sumar a alguien…</option>${fuera.map(p => `<option value="${esc(p.user_id)}">${esc(p.nombre || p.email)}</option>`).join('')}</select>
            <button class="btn chico" data-acc="gr-sumar" data-g="${g.id}">Sumar</button>` : `<span class="small muted">Ya están todos los que usan la app. Para sumar a alguien nuevo, tocá ✉️ Invitar a un amigo.</span>`}
          <button class="link small" data-acc="gr-salir" data-g="${g.id}">Salir del grupo</button></div></div>`;
    }).join('')}
    <div class="btns"><button class="btn primario" data-acc="invitar">✉️ Invitar a un amigo</button><button class="btn" data-acc="gr-crear">＋ Crear grupo</button></div>
    <div class="bloque" style="margin-top:12px"><h3>Privacidad</h3>
      <div class="small muted" style="margin-bottom:8px">Las comidas nuevas vienen marcadas así (en cada una lo podés cambiar):</div>
      <div class="chips"><button class="chip ${def === 'grupos' ? 'on' : ''}" data-acc="gr-def" data-v="grupos">👥 Mis grupos</button>
        <button class="chip ${def === 'yo' ? 'on' : ''}" data-acc="gr-def" data-v="yo">🔒 Solo yo</button></div>
      ${privadas ? `<div class="small muted" style="margin:12px 0 6px">Tenés ${privadas} ${privadas === 1 ? 'comida privada' : 'comidas privadas'} (las de antes de los grupos).</div>
        <button class="btn" data-acc="gr-abrir">👥 Mostrar todas mis comidas a mis grupos</button>` : ''}
    </div>`);
}
async function grupoAccion(acc, ds) {
  try {
    if (acc === 'gr-crear') {
      const nombre = prompt('Nombre del grupo (ej: Amigos, Familia):', ''); if (!nombre?.trim()) return;
      const { data: g, error } = await sb.from('grupos_amigos').insert({ nombre: nombre.trim() }).select().single();
      if (error) throw error;
      const r = await sb.from('grupo_miembros').insert({ grupo_id: g.id, user_id: USER.id }); if (r.error) throw r.error;
      toast('Grupo creado. Sumá a tus amigos.');
    }
    if (acc === 'gr-sumar') {
      const u = $('gr-sumar-' + ds.g)?.value; if (!u) { toast('Elegí a quién sumar'); return; }
      const { error } = await sb.from('grupo_miembros').insert({ grupo_id: ds.g, user_id: u }); if (error) throw error;
      toast(`${primerNombre(u)} ya está en el grupo`);
    }
    if (acc === 'gr-sacar') {
      if (!confirm(`¿Sacar a ${primerNombre(ds.u)} del grupo?`)) return;
      const { error } = await sb.from('grupo_miembros').delete().eq('grupo_id', ds.g).eq('user_id', ds.u); if (error) throw error;
    }
    if (acc === 'gr-salir') {
      if (!confirm('¿Salir de este grupo? Dejás de ver lo de ellos y ellos lo tuyo.')) return;
      const { error } = await sb.from('grupo_miembros').delete().eq('grupo_id', ds.g).eq('user_id', USER.id); if (error) throw error;
    }
    if (acc === 'gr-def') { await guardarVerDefecto(ds.v); toast(ds.v === 'yo' ? 'Las nuevas vienen privadas' : 'Las nuevas las ven tus grupos'); }
    if (acc === 'gr-abrir') {
      if (!confirm('Tus comidas privadas pasan a verse en tus grupos. ¿Seguimos?')) return;
      const { error } = await sb.from('items').update({ ver: 'grupos' }).eq('user_id', USER.id).eq('ver', 'yo'); if (error) throw error;
      S.items.forEach(i => { if (!i.ver || i.ver === 'yo') i.ver = 'grupos'; });
      toast('Listo: tus grupos ya ven tus comidas');
    }
    await cargarAmigos();
    verGrupos();
  } catch (e) { toast('No se pudo: ' + (e.message || e), 4000); }
}

function renderPendientes() {
  let box = $('pendientes');
  if (!box) { box = document.createElement('div'); box.id = 'pendientes'; $('resumen').before(box); }
  if (!NUBE || !AM.pendientes.length || S.seccion !== 'comidas') { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="pend-caja"><div class="pend-tit">📩 Te compartieron ${AM.pendientes.length === 1 ? 'una comida' : AM.pendientes.length + ' comidas'} para puntuar</div>
    ${AM.pendientes.map(({ c, it }) => `<div class="pend">
      <div class="pend-txt"><b>${esc(primerNombre(c.de))}</b>: ${esc(it.datos?.lugar || it.titulo || 'una comida')}${it.fecha ? ' · ' + esc(fmtFecha(it.fecha)) : ''}</div>
      <button class="btn chico" data-acc="pend" data-c="${c.id}">Puntuar</button>
      <button class="link small" data-acc="pend-no" data-c="${c.id}">Descartar</button></div>`).join('')}</div>`;
}

// El amigo arma SU reseña con el lugar, la fecha y las fotos de la comida compartida
function puntuarCompartido(cid) {
  const p = AM.pendientes.find(x => x.c.id === cid); if (!p) return;
  const o = p.it, d = o.datos || {};
  const it = nuevoItem(o);
  it.fecha = o.fecha || hoyISO();
  it.fotos = [...(o.fotos || [])];
  it.grupo = o.grupo || o.id;
  Object.assign(it.datos, { modalidad: d.modalidad || 'lugar', app: d.app || null, moneda: d.moneda || 'ARS', con: [p.c.de] });
  abrirForm(it, true);
  F.compartido = cid;
  toast(`Contá cómo te pareció a vos. Lo de ${primerNombre(p.c.de)} no se toca.`, 3500);
}

async function responderCompartido(cid, estado) {
  await sb.from('compartidos').update({ estado }).eq('id', cid);
  AM.pendientes = AM.pendientes.filter(x => x.c.id !== cid);
  renderPendientes();
}

function elegirAmigos(id) {
  const it = S.items.find(i => i.id === id); if (!it) return;
  const amigos = amigosParaElegir(), con = it.datos?.con || [];
  if (!amigos.length && !AM.equipos.length) { toast('Todavía no hay amigos en la app. Invitá a alguien desde el menú ⋯ → 👥 Grupos.', 4000); return; }
  abrirHoja(`<div class="hoja-top"><button class="link" data-acc="cerrar">Cancelar</button><h2>Compartir</h2><span></span></div>
    <div class="small muted" style="margin:0 4px 10px">"${esc(it.datos?.lugar || it.titulo)}"</div>
    ${AM.equipos.length ? `<div class="bloque"><h3>¿Quién la ve?</h3>${opcionesVer(it.ver, 'cmp-ver')}
      <div class="small muted" style="margin-top:8px">Los de tu grupo la ven en 👥 Amigos y, si fueron, pueden sumar su reseña.</div></div>` : ''}
    ${amigos.length ? `<div class="bloque"><h3>¿Fue alguien con vos?</h3>
      <div class="small muted" style="margin-bottom:10px">Le avisamos para que ponga su reseña (la ve aunque sea privada). Tu reseña no la puede cambiar.</div>
      ${amigos.map(p => `<label class="amigo"><input type="checkbox" value="${esc(p.user_id)}" ${con.includes(p.user_id) ? 'checked' : ''}> ${p.avatar ? `<img src="${esc(p.avatar)}" alt="" referrerpolicy="no-referrer">` : '<span class="av">👤</span>'} <span>${esc(p.nombre || p.email)}</span></label>`).join('')}
    </div>` : ''}
    <div class="btns"><button class="btn primario" data-acc="compartir-ok" data-id="${esc(id)}">Listo</button></div>`);
}

async function compartirCon(id) {
  const it = S.items.find(i => i.id === id); if (!it) return;
  const para = [...document.querySelectorAll('.amigo input:checked')].map(i => i.value);
  const ver = $('cmp-ver')?.dataset.sel || it.ver || 'yo';
  try {
    const antes = { ver: it.ver, con: it.datos.con };
    it.ver = ver;
    it.datos = { ...it.datos, con: para };
    if (!para.length) delete it.datos.con;
    try { await store.guardar(it); } catch (e) { Object.assign(it, { ver: antes.ver }); it.datos.con = antes.con; throw e; }
    const avisados = await avisarA(it);
    cerrarHoja(); render();
    const partes = [AM.equipos.length ? txtVer(ver) : '', avisados.length ? `le avisamos a ${avisados.map(primerNombre).join(' y ')}` : ''].filter(Boolean);
    toast('Listo: ' + partes.join(' · '), 3500);
  } catch (e) { toast('No se pudo compartir: ' + (e.message || e), 4000); }
}

// En el detalle: lo que puntuaron los demás de la misma comida y quién falta
async function mostrarGrupo(it) {
  const box = $('det-grupo'); if (!box || !NUBE) return;
  try {
    const { data: comps } = await sb.from('compartidos').select('para,estado').eq('item_id', it.id).eq('de', USER.id);
    if (!$('det-grupo')) return;
    const otros = S.otros.filter(o => o.grupo === it.grupo);
    const faltan = (comps || []).filter(c => c.estado === 'pendiente').map(c => primerNombre(c.para));
    if (!otros.length && !faltan.length) return;
    box.innerHTML = `<div class="bloque"><h3>👥 Notas de todos</h3>
      <div class="grupo-fila"><span class="nota chica ${claseNota(it.puntaje)}">${fmtNota(it.puntaje)}</span><div><b>Vos</b> · ${esc(it.titulo)}</div></div>
      ${otros.map(filaResena).join('')}
      ${faltan.length ? `<div class="small muted">Falta que puntúe: ${esc(faltan.join(', '))}</div>` : ''}</div>`;
    hidratarFotos(box);
  } catch (e) { /* sin conexión */ }
}

// =====================================================================
//  Arranque y sesión
// =====================================================================
async function cargar() {
  try {
    S.items = await store.cargar();
    $('aviso').classList.add('hidden');
    if (NUBE && USER?.aud) cargarAmigos().catch(() => {});
  } catch (e) {
    S.items = store.cache();
    $('aviso').textContent = 'Sin conexión: estás viendo lo último que se cargó. Para agregar o editar necesitás internet.';
    $('aviso').classList.remove('hidden');
  }
  render();
}

async function salir() {
  try { localStorage.removeItem('rk.cache.' + USER.id); localStorage.removeItem('rk.ultimoUsuario'); } catch (e) {}
  await sb.auth.signOut().catch(() => {});
  location.reload();
}

function mostrarLogin(msg) {
  $('login').classList.remove('hidden');
  $('login-err').classList.toggle('hidden', !msg); $('login-err').textContent = msg || '';
}

function iniciarSesion(user) {
  USER = user;
  try { localStorage.setItem('rk.ultimoUsuario', JSON.stringify({ id: user.id, email: user.email })); } catch (e) {}
  $('login').classList.add('hidden');
  cargar();
  if (NUBE && user.aud) actualizarPerfil().catch(() => {});
}

$('btn-google').onclick = () => sb.auth.signInWithOAuth({ provider: 'google',
  options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } } });

(async function inicio() {
  render();
  if (!NUBE) {
    $('aviso').innerHTML = '<b>Modo local:</b> lo que cargues queda solo en este navegador.';
    $('aviso').classList.remove('hidden');
    S.items = await store.cargar(); render();
    return;
  }
  const params = new URLSearchParams(location.search + '&' + location.hash.slice(1));
  const errDesc = params.get('error_description');
  if (errDesc) {
    history.replaceState(null, '', location.pathname);
    mostrarLogin(/autorizad|database error|saving new user/i.test(errDesc) ? 'Esa cuenta de Google no tiene acceso a esta app.' : 'No se pudo entrar: ' + errDesc);
    return;
  }
  let session = null, fallo = false;
  try { const r = await sb.auth.getSession(); session = r.data.session; fallo = !!r.error; } catch (e) { fallo = true; }
  if (session) iniciarSesion(session.user);
  else {
    let ultimo = null; try { ultimo = JSON.parse(localStorage.getItem('rk.ultimoUsuario') || 'null'); } catch (e) {}
    if (ultimo && (fallo || !navigator.onLine)) iniciarSesion(ultimo); else mostrarLogin();
  }
  sb.auth.onAuthStateChange((ev, s) => {
    if (ev === 'SIGNED_IN' && s && (!USER || USER.id !== s.user.id)) iniciarSesion(s.user);
  });
})();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
