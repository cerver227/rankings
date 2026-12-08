// =====================================================================
//  Mis Rankings — función "cargar-ia" (Supabase Edge Function)
//  Recibe un audio, un texto y/o una foto, y devuelve los campos de la
//  comida en JSON para completar el formulario. La clave de OpenAI vive
//  acá como secreto (OPENAI_API_KEY); nunca llega a la app.
//  Modelos configurables con los secretos OPENAI_MODEL y OPENAI_TRANSCRIBE_MODEL.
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
  cocina: N('string'),
  puntaje: N('number'),
  precio_calidad: N('number'),
  precio: N('number'),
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

const SISTEMA = `Sos el asistente de una app personal para puntuar comidas. El usuario es de Argentina y te cuenta (hablado o escrito, en castellano rioplatense) qué comió y cómo le fue. Tu tarea es completar los campos de la ficha.

Reglas:
- Completá SOLO lo que el usuario dijo o se deduce con seguridad. Lo que no mencionó va en null (o [] en etiquetas). No inventes puntajes, precios ni lugares.
- plato: nombre corto y claro del plato (ej: "Hamburguesa doble cheddar"). Si comió varias cosas, el plato principal; lo demás va en notas.
- lugar: nombre del local. Si coincide con uno de los "lugares ya cargados", usá exactamente esa escritura.
- cocina: tipo de comida en una o dos palabras (Hamburguesa, Pizza, Parrilla, Pastas, Sushi, Empanadas, Milanesa, Café / Brunch, Helado, Mexicana, Árabe, Peruana, China, Sándwich, Postre, Vegetariana u otra).
- Puntajes (puntaje, precio_calidad, atencion, ambiente) de 1 a 10, con medios puntos como máximo. "un 8 y medio" = 8.5. Si da una opinión clara sin número ("espectacular", "malísimo", "zafa"), podés traducirla a un puntaje aproximado solo para "puntaje"; para los otros, solo si hay número o una opinión muy explícita.
- precio: el total que pagó, como número. "24 lucas" o "24 mil" = 24000; "una luca" = 1000. personas: entre cuántos se pagó ese total ("entre los dos" = 2). Moneda ARS salvo que diga otra (dólares = USD, reales = BRL, etc.).
- modalidad: "lugar" si comió en el local, "delivery" si lo pidió, "takeaway" si lo fue a buscar. app: por dónde pidió el delivery.
- conviene: si dice que conviene ir al local, pedir delivery o que da igual.
- volveria: si, quizas o no.
- espera: minutos que tardó, como número.
- fecha: en formato AAAA-MM-DD. Usá la fecha de hoy que te paso para resolver "ayer", "el sábado", etc. Si no dice nada, null.
- direccion y barrio: solo si los menciona.
- etiquetas: palabras clave útiles para buscar después (ej: "picante", "sin TACC", "para ir con amigos"). Pocas, en minúscula.
- notas: lo que quiera recordar y no entra en otros campos (qué pedir, qué evitar, detalles), breve, en primera persona, con sus palabras. null si no hay nada más.
- Si mandó una foto, usala para reconocer el plato si no lo nombró, pero no la uses para inventar el puntaje.`;

function aBase64(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

// Solo deja pasar a usuarios logueados que estén en la lista de autorizados
async function usuarioAutorizado(req: Request): Promise<boolean> {
  const url = Deno.env.get('SUPABASE_URL')!;
  const anon = req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY') || '';
  const auth = req.headers.get('Authorization') || '';
  const r = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anon, Authorization: auth } });
  if (!r.ok) return false;
  const user = await r.json();
  if (!user?.email) return false;
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!service) return true; // las cuentas ya solo se pueden crear con emails autorizados
  const q = await fetch(`${url}/rest/v1/autorizados?select=email&email=ilike.${encodeURIComponent(user.email)}`,
    { headers: { apikey: service, Authorization: `Bearer ${service}` } });
  return q.ok && (await q.json()).length > 0;
}

// Tope propio de usos (además del límite de gasto de OpenAI). Se cuenta en la base, de forma atómica.
// Por defecto 40 por día y 200 por mes (cada dictado y cada ficha cuentan uno); se cambian con los secretos IA_MAX_DIA e IA_MAX_MES.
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
    const audio = form.get('audio');
    const foto = form.get('foto');
    const texto = String(form.get('texto') || '').trim();
    const hoy = String(form.get('hoy') || new Date().toISOString().slice(0, 10));
    const lugares = String(form.get('lugares') || '').slice(0, 3000);
    const soloTranscribir = form.get('solo_transcribir') === '1';
    const hayAlgo = (audio instanceof File && audio.size > 0) || texto || (foto instanceof File && foto.size > 0);
    if (!hayAlgo) return json({ error: 'Grabá un audio, escribí algo o agregá una foto.' }, 400);

    // Si no pudo contar el uso, no llama a la IA (mejor fallar que gastar de más)
    const uso = await quedanUsos(req);
    if (uso === 'dia') return json({ error: 'Llegaste al máximo de cargas con IA por hoy. Mañana podés seguir (o cargalo a mano).' }, 429);
    if (uso === 'mes') return json({ error: 'Llegaste al máximo de cargas con IA de este mes. Podés seguir cargando a mano.' }, 429);
    if (uso !== 'ok') return json({ error: 'No se pudo verificar el límite de uso. Probá de nuevo en un rato.' }, 503);

    // 1) Audio -> texto
    let transcripcion = '';
    if (audio instanceof File && audio.size > 0) {
      if (audio.size > 20 * 1024 * 1024) return json({ error: 'El audio es muy largo (máx. ~20 MB).' }, 400);
      const fd = new FormData();
      fd.append('file', audio, audio.name || 'audio.webm');
      fd.append('model', Deno.env.get('OPENAI_TRANSCRIBE_MODEL') || 'gpt-transcribe');
      fd.append('language', 'es');
      const r = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: fd,
      });
      const j = await r.json();
      if (!r.ok) return json({ error: 'No se pudo transcribir el audio: ' + (j?.error?.message || r.status) }, 502);
      transcripcion = String(j.text || '').trim();
    }
    // Dictado: solo devuelve el texto para que el usuario lo revise antes de mandarlo
    if (soloTranscribir) return json({ transcripcion });

    const relato = [texto, transcripcion].filter(Boolean).join('\n');
    const hayFoto = foto instanceof File && foto.size > 0;
    if (!relato && !hayFoto) return json({ error: 'Grabá un audio, escribí algo o agregá una foto.' }, 400);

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
        model: Deno.env.get('OPENAI_MODEL') || 'gpt-6.2-sol',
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

    return json({ datos, transcripcion });
  } catch (e) {
    return json({ error: 'Error en el servidor: ' + ((e as Error).message || e) }, 500);
  }
});
