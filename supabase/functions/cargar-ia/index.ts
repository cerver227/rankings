// =====================================================================
//  Mis Rankings — función "cargar-ia" (Supabase Edge Function)
//  Recibe un texto (escrito o dictado en el teléfono) y/o una foto, y devuelve
//  los campos de la comida en JSON para completar el formulario. No recibe audio. La clave de OpenAI vive
//  acá como secreto (OPENAI_API_KEY); nunca llega a la app.
//  Modelo: gpt-6-luna (el más barato de OpenAI); se cambia con el secreto OPENAI_MODEL.
//  Necesita la función SQL usar_ia (ver supabase/esquema.sql) para el tope de usos.
// =====================================================================

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const N = (t: string) => ({ type: [t, 'null'] });
const E = (vals: string[]) => ({ type: ['string', 'null'], enum: [...vals, null] });
const PROPS: Record<string, unknown> = {
  plato: N('string'),
  lugar: N('string'),
  sucursal: N('string'),
  cocina: N('string'),
  puntaje: N('number'),
  precio_calidad: N('number'),
  precio: N('number'),
  precio_plato: N('number'),
  personas: N('integer'),
  moneda: E(['ARS', 'USD', 'EUR', 'BRL', 'CLP', 'UYU']),
  modalidad: E(['lugar', 'delivery', 'takeaway']),
  app: E(['PedidosYa', 'Rappi', 'Directo al local', 'Otra']),
  conviene: E(['lugar', 'delivery', 'igual']),
  volveria: E(['si', 'quizas', 'no']),
  momento: E(['Desayuno', 'Almuerzo', 'Merienda', 'Cena', 'Picada']),
  atencion: N('number'),
  ambiente: N('number'),
  porcion: E(['Chica', 'Justa', 'Abundante']),
  espera: N('integer'),
  con_quien: N('string'),
  direccion: N('string'),
  barrio: N('string'),
  fecha: N('string'),
  etiquetas: { type: 'array', items: { type: 'string' } },
  notas: N('string'),
};
const SCHEMA = { type: 'object', properties: PROPS, required: Object.keys(PROPS), additionalProperties: false };

const SISTEMA = `Sos el asistente de una app personal para puntuar comidas. El usuario es de Argentina y te cuenta (hablado o escrito, en castellano rioplatense) qué comió y cómo le fue. Tu tarea es completar los campos de la ficha. Todo lo que cuenta es sobre comida: interpretalo con conocimiento de platos, comidas típicas y locales/cadenas de Argentina.

MUY IMPORTANTE: casi siempre el texto viene de un DICTADO POR VOZ del celular y tiene errores de transcripción (palabras mal escritas, cortadas o que suenan parecido). Interpretá por cómo suena y por el contexto, y escribí todo bien:
- "rap" = wrap, "cesar" = César, "tea conection" / "ti conection" = Tea Connection, "mostaza" puede ser la cadena Mostaza, "fresa" puede ser "fresca", etc.
- Números dictados raros: "por I en cuatro", "pa mi un cuatro" ≈ "para mí un 4". "un siete y medio" = 7.5.
- Escribí plato y lugar con mayúsculas, tildes y la ortografía real del local (ej: "Wrap César", "Tea Connection").

Reglas:
- Completá SOLO lo que el usuario dijo o se deduce con seguridad. Lo que no mencionó va en null (o [] en etiquetas). No inventes puntajes, precios ni lugares.
- plato: nombre corto y claro del plato (ej: "Hamburguesa doble cheddar"). Si comió varias cosas, el plato principal; lo demás va en notas.
- lugar: nombre del local. Si coincide con uno de los "lugares ya cargados", usá exactamente esa escritura.
- cocina: tipo de comida en una o dos palabras. Usá una de estas si encaja bien: Hamburguesa, Pizza, Parrilla, Pastas, Sushi, Empanadas, Milanesa, Café / Brunch, Helado, Mexicana, Árabe, Peruana, China, Sándwich, Postre, Vegetariana. Si no encaja, poné la que corresponda aunque no esté en la lista (ej: Wrap, Ensalada, Poke, Tacos).
- Puntajes (puntaje, precio_calidad, atencion, ambiente) de 1 a 10, con medios puntos como máximo. "un 8 y medio" = 8.5. Si da una opinión clara sin número ("espectacular", "malísimo", "zafa"), podés traducirla a un puntaje aproximado solo para "puntaje"; para los otros, solo si hay número o una opinión muy explícita.
- lugar: el nombre de la marca/local SIN la sucursal ("Sushi Club", no "Sushi Club Caballito"). sucursal: solo si dice cuál ("el de Caballito", "el de Pedro Goyena" → "Caballito" / "Pedro Goyena"); si no, null.
- precio_plato: lo que salió SOLO su plato, si lo dice aparte ("el sushi salió 30 lucas"). Si da un solo número y no aclara, va en precio.
- precio: el total de la cuenta (con todo: bebidas, postre, propina), como número. "24 lucas" o "24 mil" = 24000; "una luca" = 1000. personas: entre cuántos se pagó ese total ("entre los dos" = 2). Moneda ARS salvo que diga otra (dólares = USD, reales = BRL, etc.).
- modalidad: "delivery" si lo pidió para que se lo traigan: "pedimos en X", "pedí de X", "pedí a X", "pedí por Rappi/PedidosYa", "me llegó", "lo pedimos a casa". "lugar" si comió en el local: "fui/fuimos a X", "comí en X" (si está en el local y dice "me pedí un...", sigue siendo lugar). "takeaway" si lo fue a buscar o lo compró para llevar. app: por dónde pidió el delivery.
- conviene: si dice que conviene ir al local, pedir delivery o que da igual.
- volveria: si, quizas o no.
- espera: minutos que tardó, como número.
- fecha: en formato AAAA-MM-DD. Usá la fecha de hoy que te paso para resolver "ayer", "el sábado", etc. Si no dice nada, null.
- direccion y barrio: solo si los menciona.
- etiquetas: palabras clave útiles para buscar después (ej: "picante", "sin TACC", "para ir con amigos"). Pocas, en minúscula.
- Frases como "no lo pude terminar" o "me quedé con hambre" van en porcion (Abundante / Chica) y/o en notas, no en el puntaje.
- notas: lo que quiera recordar y no entra en otros campos (qué pedir, qué evitar, detalles), breve, en primera persona, con sus palabras. null si no hay nada más.
- Si mandó una foto, usala para reconocer el plato si no lo nombró, pero no la uses para inventar el puntaje.`;

function aBase64(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

// Solo deja pasar sesiones válidas. Que el email esté en `autorizados` lo revisa la función SQL usar_ia.
async function usuarioAutorizado(req: Request): Promise<boolean> {
  const url = Deno.env.get('SUPABASE_URL')!;
  const anon = req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY') || '';
  const auth = req.headers.get('Authorization') || '';
  const r = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anon, Authorization: auth } });
  if (!r.ok) return false;
  const user = await r.json();
  return !!user?.email;
}

// Tope propio de usos (además del límite de gasto de OpenAI). Se cuenta en la base, de forma atómica.
// Por defecto 40 por día y 200 por mes (cada ficha completada cuenta uno); se cambian con los secretos IA_MAX_DIA e IA_MAX_MES.
async function quedanUsos(req: Request): Promise<string> {
  const url = Deno.env.get('SUPABASE_URL')!;
  const anon = req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY') || '';
  const r = await fetch(`${url}/rest/v1/rpc/usar_ia`, {
    method: 'POST',
    headers: { apikey: anon, Authorization: req.headers.get('Authorization') || '', 'Content-Type': 'application/json' },
    body: JSON.stringify({ max_dia: +(Deno.env.get('IA_MAX_DIA') || 40), max_mes: +(Deno.env.get('IA_MAX_MES') || 200) }),
  });
  if (!r.ok) return 'error';
  return String(await r.json());
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Usá POST' }, 405);
  try {
    if (!(await usuarioAutorizado(req))) return json({ error: 'No autorizado' }, 401);
    const key = Deno.env.get('OPENAI_API_KEY');
    if (!key) return json({ error: 'Falta cargar la clave de OpenAI (secreto OPENAI_API_KEY) en Supabase.' }, 500);

    const form = await req.formData();

    // Búsqueda de locales en Google Places (clave en el secreto GOOGLE_PLACES_KEY, tope diario en Google Cloud).
    // No usa OpenAI ni cuenta como uso.
    const buscar = String(form.get('buscar_lugar') || '').trim().slice(0, 200);
    if (buscar) {
      const gkey = Deno.env.get('GOOGLE_PLACES_KEY');
      if (!gkey) return json({ error: 'sin_google' }, 501);
      const lat = Number(form.get('lat')), lng = Number(form.get('lng'));
      const body: Record<string, unknown> = { textQuery: buscar, languageCode: 'es', regionCode: 'AR', pageSize: 8 };
      if (isFinite(lat) && isFinite(lng) && (lat || lng)) {
        body.locationBias = { circle: { center: { latitude: lat, longitude: lng }, radius: 30000 } };
      }
      const r = await fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json', 'X-Goog-Api-Key': gkey,
          'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location,places.googleMapsUri',
        },
        body: JSON.stringify(body),
      });
      const j = await r.json();
      if (r.status === 429) return json({ error: 'tope_google' }, 429);
      if (!r.ok) return json({ error: 'Google: ' + (j?.error?.message || r.status) }, 502);
      const lugares = (j.places || []).filter((p: any) => p.location).map((p: any) => ({
        id: p.id || '',
        nombre: p.displayName?.text || '',
        direccion: String(p.formattedAddress || '').replace(/,\s*Argentina$/, ''),
        lat: p.location.latitude, lng: p.location.longitude,
        maps_url: p.googleMapsUri || '',
      }));
      return json({ lugares });
    }

    // Web de un local (para mostrar su logo). Se pide una sola vez por lugar, al elegirlo.
    // Place Details con solo websiteUri: 1.000 gratis por mes en Google. No usa OpenAI ni cuenta como uso.
    const webLugar = String(form.get('web_lugar') || '').trim();
    if (webLugar) {
      if (!/^[A-Za-z0-9_-]{10,300}$/.test(webLugar)) return json({ error: 'Lugar inválido' }, 400);
      const gkey = Deno.env.get('GOOGLE_PLACES_KEY');
      if (!gkey) return json({ error: 'sin_google' }, 501);
      const r = await fetch(`https://places.googleapis.com/v1/places/${webLugar}`, {
        headers: { 'X-Goog-Api-Key': gkey, 'X-Goog-FieldMask': 'websiteUri' },
      });
      const j = await r.json();
      if (r.status === 429) return json({ error: 'tope_google' }, 429);
      if (!r.ok) return json({ error: 'Google: ' + (j?.error?.message || r.status) }, 502);
      return json({ web: j.websiteUri || '' });
    }

    // Link corto de Google Maps (maps.app.goo.gl): lo abre y devuelve el link largo, que trae la ubicación.
    // No usa OpenAI ni cuenta como uso.
    const linkMaps = String(form.get('link_maps') || '').trim();
    if (linkMaps) {
      let u: URL;
      try { u = new URL(linkMaps); } catch { return json({ error: 'Link inválido' }, 400); }
      const corto = (h: URL) => h.hostname === 'maps.app.goo.gl' || (h.hostname === 'goo.gl' && h.pathname.startsWith('/maps'));
      if (!corto(u)) return json({ error: 'Solo links de Google Maps' }, 400);
      for (let i = 0; i < 5; i++) {
        const r = await fetch(u.toString(), { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0' } });
        const loc = r.headers.get('location');
        await r.body?.cancel();
        if (!loc) break;
        u = new URL(loc, u);
        if (u.hostname.startsWith('consent.') && u.searchParams.get('continue')) u = new URL(u.searchParams.get('continue')!);
        if (!/(^|\.)google\.[a-z.]+$|(^|\.)goo\.gl$/.test(u.hostname)) return json({ error: 'El link no lleva a Google Maps' }, 400);
        if (/!3d-?\d|@-?\d+\.\d+,-?\d+\.\d+/.test(u.toString())) break;
      }
      // Si el link largo no trae coordenadas, las busca en la página de Google Maps
      let final = u.toString();
      if (!/!3d-?\d|@-?\d+\.\d+,-?\d+\.\d+/.test(final)) {
        try {
          const html = await (await fetch(final, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'es' } })).text();
          const m = html.match(/center=(-?\d+\.\d+)%2C(-?\d+\.\d+)/) || html.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || html.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
          if (m) final += (final.includes('?') ? '&' : '?') + `ll=${m[1]},${m[2]}`;
        } catch { /* sin coordenadas */ }
      }
      return json({ url: final });
    }
    const foto = form.get('foto');
    const relato = String(form.get('texto') || '').trim().slice(0, 8000);
    const hoy = String(form.get('hoy') || new Date().toISOString().slice(0, 10));
    const lugares = String(form.get('lugares') || '').slice(0, 3000);
    const hayFoto = foto instanceof File && foto.size > 0;
    if (!relato && !hayFoto) return json({ error: 'Escribí o dictá cómo fue (o agregá una foto).' }, 400);

    // Si no pudo contar el uso, no llama a la IA (mejor fallar que gastar de más)
    const uso = await quedanUsos(req);
    if (uso === 'no_autorizado' || uso === 'sin_usuario') return json({ error: 'No autorizado' }, 403);
    if (uso === 'dia') return json({ error: 'Llegaste al máximo de cargas con IA por hoy. Mañana podés seguir (o cargalo a mano).' }, 429);
    if (uso === 'mes') return json({ error: 'Llegaste al máximo de cargas con IA de este mes. Podés seguir cargando a mano.' }, 429);
    if (uso !== 'ok') return json({ error: 'No se pudo verificar el límite de uso. Probá de nuevo en un rato.' }, 503);

    // 2) Texto (+ foto) -> campos
    const contenido: unknown[] = [{
      type: 'text',
      text: `Fecha de hoy: ${hoy}\nLugares ya cargados: ${lugares || '(ninguno)'}\n\nLo que contó el usuario:\n${relato || '(no contó nada, solo mandó la foto)'}`,
    }];
    if (hayFoto) {
      if ((foto as File).size > 4 * 1024 * 1024) return json({ error: 'La foto es muy pesada.' }, 400);
      contenido.push({ type: 'image_url', image_url: { url: `data:${(foto as File).type || 'image/jpeg'};base64,${aBase64(await (foto as File).arrayBuffer())}` } });
    }
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: Deno.env.get('OPENAI_MODEL') || 'gpt-6-luna',
        messages: [{ role: 'system', content: SISTEMA }, { role: 'user', content: contenido }],
        response_format: { type: 'json_schema', json_schema: { name: 'comida', strict: true, schema: SCHEMA } },
      }),
    });
    const j = await r.json();
    if (!r.ok) return json({ error: 'La IA no respondió: ' + (j?.error?.message || r.status) }, 502);
    const msg = j.choices?.[0]?.message;
    if (msg?.refusal) return json({ error: 'La IA no quiso completar esto: ' + msg.refusal }, 422);
    let datos;
    try { datos = JSON.parse(msg?.content || ''); } catch { return json({ error: 'La IA devolvió algo que no se pudo leer. Probá de nuevo.' }, 502); }

    return json({ datos });
  } catch (e) {
    return json({ error: 'Error en el servidor: ' + ((e as Error).message || e) }, 500);
  }
});
