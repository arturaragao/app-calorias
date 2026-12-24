// clima.js — integração leve de clima local (Open-Meteo para previsão/geocoding e BigDataCloud para nome da cidade,
// ambos gratuitos e sem chave de API) para estimar perda extra por suor na meta diária de hidratação a partir da
// temperatura e da umidade relativa do ar (Índice de Calor NOAA / Rothfusz).
// Privacidade: envia apenas coordenadas arredondadas (~1 km) ou o nome da cidade; nunca envia dados pessoais.

import { chaveData } from './utils.js';

const CHAVE_CACHE_HIST = 'dietaClimaHist';
const TTL_MS = 2 * 60 * 60 * 1000; // atualiza no máximo a cada 2 h para o mesmo dia/local
const MAX_DIAS_HIST = 30;

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const arred50 = (v) => Math.round(v / 50) * 50;
const numFinito = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// ---------- Lógica pura (testada em tests/run.js) ----------

/**
 * Índice de Calor (Heat Index, °C) pela equação oficial NOAA / Rothfusz (1990),
 * combinando temperatura do ar (°C) e umidade relativa (%).
 * Abaixo de 20 °C devolve a própria temperatura; entre 20 e 26,7 °C usa Steadman simples.
 */
export function calcularIndiceCalor(tempC, umidadePct = 50) {
  const tC = numFinito(tempC);
  if (tC == null) return null;
  const ur = numFinito(umidadePct);
  const rh = clamp(ur != null ? ur : 50, 5, 100);
  if (tC < 20) return Math.round(tC * 10) / 10;

  const tF = (tC * 9) / 5 + 32;
  const simplesF = 0.5 * (tF + 61.0 + (tF - 68.0) * 1.2 + rh * 0.094);
  let hiF = (simplesF + tF) / 2;

  if (hiF >= 80) {
    hiF = -42.379
      + 2.04901523 * tF
      + 10.14333127 * rh
      - 0.22475541 * tF * rh
      - 0.00683783 * tF * tF
      - 0.05481717 * rh * rh
      + 0.00122874 * tF * tF * rh
      + 0.00085282 * tF * rh * rh
      - 0.00000199 * tF * tF * rh * rh;

    if (rh < 13 && tF >= 80 && tF <= 112) {
      hiF -= ((13 - rh) / 4) * Math.sqrt((17 - Math.abs(tF - 95)) / 17);
    } else if (rh > 85 && tF >= 80 && tF <= 87) {
      hiF += ((rh - 85) / 10) * ((87 - tF) / 5);
    }
  }

  const hiC = ((hiF - 32) * 5) / 9;
  const finalC = tC >= 25 && rh >= 55 ? Math.max(tC, hiC) : hiC;
  return Math.round(finalC * 10) / 10;
}

/**
 * Seleciona o par (temperatura, umidade) do horário de maior estresse térmico do dia a partir das séries
 * horárias da Open-Meteo, evitando cruzar a temperatura máxima da tarde com a umidade alta da madrugada/manhã.
 */
export function extrairPicoTermicoHorario(temps = [], umids = []) {
  if (!Array.isArray(temps) || !Array.isArray(umids) || !temps.length) return null;
  let melhor = null;
  const n = Math.min(temps.length, umids.length);
  for (let i = 0; i < n; i += 1) {
    const t = numFinito(temps[i]);
    const u = numFinito(umids[i]);
    if (t == null || u == null) continue;
    const hi = calcularIndiceCalor(t, u);
    if (!melhor || hi > melhor.hi || (hi === melhor.hi && t > melhor.tempC)) {
      melhor = { tempC: Math.round(t * 10) / 10, umidadePct: Math.round(clamp(u, 5, 100)), hi };
    }
  }
  return melhor;
}

/**
 * Estima o acréscimo diário de líquidos (mL) por perda sudoral climática a partir de temperatura e umidade.
 * Referências: NASEM/IOM DRI for Water (2005), EFSA (2010) e ACSM Exercise and Fluid Replacement (Sawka et al., 2007).
 * - Clima ameno/frio (HI < 24 °C): +0 mL.
 * - Quente leve (24–27 °C): +150 a +250 mL.
 * - Calor moderado (27–32 °C): +250 a +500 mL.
 * - Calor forte / abafado (32–38 °C): +500 a +800 mL.
 * - Calor extremo (>= 38 °C): +800 a +1.000 mL.
 * - Interação clima × treino: treinar em dias quentes/úmidos (HI >= 27 °C) soma +150 a +300 mL extras.
 */
export function calcularAjusteAguaClima(clima, { treino = false } = {}) {
  if (!clima || typeof clima !== 'object') return null;
  const candidatosT = [numFinito(clima.tempMaxC), numFinito(clima.tempAtualC)].filter((v) => v != null);
  if (!candidatosT.length) return null;
  const tempC = Math.round(Math.max(...candidatosT) * 10) / 10;

  const urDireta = numFinito(clima.umidadePct);
  const urFallback = numFinito(clima.umidadeMaxPct);
  const umidadePct = Math.round(clamp(urDireta ?? urFallback ?? 60, 5, 100));
  const indiceCalorC = calcularIndiceCalor(tempC, umidadePct);
  if (indiceCalorC == null) return null;

  let baseClima = 0;
  let faixa = 'ameno';
  let rotuloFaixa = 'Clima ameno';

  if (indiceCalorC < 24) {
    baseClima = 0;
    faixa = 'ameno';
    rotuloFaixa = tempC <= 18 ? 'Clima fresco' : 'Clima ameno';
  } else if (indiceCalorC < 27) {
    baseClima = 150 + ((indiceCalorC - 24) / 3) * 100;
    faixa = 'morno';
    rotuloFaixa = 'Quente leve';
  } else if (indiceCalorC < 32) {
    baseClima = 250 + ((indiceCalorC - 27) / 5) * 250;
    faixa = 'quente';
    rotuloFaixa = 'Calor moderado';
  } else if (indiceCalorC < 38) {
    baseClima = 500 + ((indiceCalorC - 32) / 6) * 300;
    faixa = 'muito_quente';
    rotuloFaixa = umidadePct >= 70 ? 'Quente e úmido' : 'Calor forte';
  } else {
    baseClima = 800 + Math.min(1, (indiceCalorC - 38) / 6) * 200;
    faixa = 'extremo';
    rotuloFaixa = umidadePct >= 70 ? 'Calor extremo e úmido' : 'Calor extremo';
  }

  // Umidade muito alta (>= 75%) dificulta evaporação do suor mesmo em calor limítrofe (23–27 °C), preservando monotonicidade (teto 250 mL abaixo de 27 °C)
  if (tempC >= 23 && umidadePct >= 75 && indiceCalorC < 27) {
    baseClima = Math.min(250, Math.max(baseClima + 50, 150));
    if (faixa === 'ameno') { faixa = 'morno'; rotuloFaixa = 'Abafado'; }
  }

  const baseClimaMl = Math.min(1000, arred50(baseClima));

  let extraTreinoCalorMl = 0;
  if (treino && indiceCalorC >= 27) {
    extraTreinoCalorMl = indiceCalorC >= 36 ? 300 : indiceCalorC >= 31 ? 200 : 150;
  }

  const ajusteMl = Math.min(1300, arred50(baseClimaMl + extraTreinoCalorMl));
  const cidade = String(clima.cidade || '').trim();
  const sensTxt = indiceCalorC >= tempC + 1.5 ? ` (sens. ${Math.round(indiceCalorC)} °C)` : '';
  const resumo = `${cidade ? cidade + ' · ' : ''}${Math.round(tempC)} °C · ${umidadePct}% UR${sensTxt}`;

  return {
    ajusteMl,
    baseClimaMl,
    extraTreinoCalorMl,
    tempC,
    umidadePct,
    indiceCalorC,
    faixa,
    rotuloFaixa,
    cidade,
    resumo,
  };
}

// ---------- Cache local por data (localStorage — não polui sync) ----------

function lerHistoricoClima() {
  try {
    const raw = localStorage.getItem(CHAVE_CACHE_HIST);
    const obj = raw ? JSON.parse(raw) : {};
    return obj && typeof obj === 'object' ? obj : {};
  } catch {
    return {};
  }
}

function gravarClimaNoHistorico(reg) {
  if (!reg?.data) return;
  try {
    const hist = lerHistoricoClima();
    hist[reg.data] = reg;
    const datas = Object.keys(hist).sort();
    while (datas.length > MAX_DIAS_HIST) {
      delete hist[datas.shift()];
    }
    localStorage.setItem(CHAVE_CACHE_HIST, JSON.stringify(hist));
  } catch {}
}

/** Lê o clima salvo em cache para uma data específica (padrão: hoje). */
export function lerClimaCache(data = chaveData()) {
  const hist = lerHistoricoClima();
  return hist[data] || null;
}

export const lerClimaCacheHoje = () => lerClimaCache(chaveData());

export function limparClimaCacheHoje() {
  try {
    const hist = lerHistoricoClima();
    delete hist[chaveData()];
    localStorage.setItem(CHAVE_CACHE_HIST, JSON.stringify(hist));
  } catch {}
}

// ---------- Consulta Open-Meteo e Geolocalização ----------

const arredCoord = (v) => {
  const n = numFinito(v);
  return n == null ? null : Math.round(n * 100) / 100;
};

async function fetchJsonTimeout(url, ms = 7000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

/** Busca cidades por nome via Open-Meteo Geocoding (sem chave de API). */
export async function buscarCidades(termo) {
  const q = String(termo || '').trim();
  if (q.length < 2) return [];
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=pt&format=json`;
  const data = await fetchJsonTimeout(url, 7000);
  const lista = Array.isArray(data?.results) ? data.results : [];
  return lista
    .map((c) => ({
      nome: c.name,
      uf: c.admin1 || '',
      pais: c.country_code || '',
      lat: arredCoord(c.latitude),
      lon: arredCoord(c.longitude),
    }))
    .filter((c) => c.lat != null && c.lon != null);
}

/** Descobre o nome da cidade para um par lat/lon arredondado (~1 km). */
async function resolverNomeCidade(lat, lon) {
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=pt`;
    const d = await fetchJsonTimeout(url, 5000);
    const nome = d?.city || d?.locality || d?.principalSubdivision || '';
    return String(nome).trim();
  } catch {
    return '';
  }
}

/** Consulta temperatura e umidade pareadas pelo pico térmico horário de hoje na Open-Meteo. */
export async function consultarClimaCoords(lat, lon, cidadeNome = '', { gravar = true } = {}) {
  const la = arredCoord(lat);
  const lo = arredCoord(lon);
  if (la == null || lo == null) throw new Error('Coordenadas inválidas.');
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&current=temperature_2m,relative_humidity_2m&hourly=temperature_2m,relative_humidity_2m&daily=temperature_2m_max,relative_humidity_2m_mean&timezone=auto&forecast_days=1`;
  const [meteo, nomeResolvido] = await Promise.all([
    fetchJsonTimeout(url, 8000),
    cidadeNome ? Promise.resolve(cidadeNome) : resolverNomeCidade(la, lo),
  ]);

  const tempAtualC = numFinito(meteo?.current?.temperature_2m);
  const umidAtual = numFinito(meteo?.current?.relative_humidity_2m);
  const tempMaxDiaria = numFinito(meteo?.daily?.temperature_2m_max?.[0]);
  const umidMedia = numFinito(meteo?.daily?.relative_humidity_2m_mean?.[0]);
  const picoHorario = extrairPicoTermicoHorario(meteo?.hourly?.temperature_2m, meteo?.hourly?.relative_humidity_2m);

  // Usa o par (temp, UR) do horário de maior estresse térmico do dia; fallback seguro para daily/current
  const tempMaxC = picoHorario?.tempC ?? (tempMaxDiaria != null ? Math.round(tempMaxDiaria * 10) / 10 : (tempAtualC != null ? Math.round(tempAtualC * 10) / 10 : null));
  let umidadePct = picoHorario?.umidadePct ?? null;
  if (umidadePct == null) {
    if (umidAtual != null && umidMedia != null) umidadePct = Math.round(umidAtual * 0.5 + umidMedia * 0.5);
    else umidadePct = umidMedia ?? umidAtual ?? 60;
  }

  const reg = {
    data: chaveData(),
    lat: la,
    lon: lo,
    cidade: nomeResolvido || 'Sua região',
    tempMaxC,
    tempAtualC: tempAtualC != null ? Math.round(tempAtualC * 10) / 10 : null,
    umidadePct: Math.round(clamp(umidadePct, 5, 100)),
    atualizadoEm: Date.now(),
  };
  if (reg.tempMaxC == null && reg.tempAtualC == null) throw new Error('Clima indisponível agora.');
  if (gravar) gravarClimaNoHistorico(reg);
  return reg;
}

/** Obtém posição do navegador (sem precisão fina para rapidez e privacidade). */
export function obterPosicaoGPS(timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Localização indisponível neste navegador.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = arredCoord(pos.coords.latitude);
        const lon = arredCoord(pos.coords.longitude);
        if (lat == null || lon == null) reject(new Error('Coordenadas indisponíveis.'));
        else resolve({ lat, lon });
      },
      (err) => {
        if (err?.code === 1) reject(new Error('Permissão de localização negada. Você pode escolher sua cidade manualmente.'));
        else reject(new Error('Não consegui obter sua localização agora.'));
      },
      { enableHighAccuracy: false, maximumAge: 30 * 60 * 1000, timeout: timeoutMs },
    );
  });
}

async function permissaoGPSConcedida() {
  try {
    if (!navigator.permissions?.query) return false;
    const st = await navigator.permissions.query({ name: 'geolocation' });
    return st.state === 'granted';
  } catch {
    return false;
  }
}

let consultaSilenciosa = null;
let seqConsulta = 0;

/**
 * Atualiza o clima de hoje conforme a configuração de água:
 * - `interativo: false` (abertura automática do Diário): só usa GPS se a permissão já foi concedida antes,
 *   ou usa a cidade salva. Nunca dispara popup de permissão sem o usuário clicar.
 * - `interativo: true` (botão "Usar localização" / "Atualizar clima"): pode pedir permissão de GPS e avisa se offline.
 */
export async function atualizarClimaHoje(cfgAgua = {}, { forcar = false, interativo = false } = {}) {
  if (cfgAgua?.climaAuto === false) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (interativo) throw new Error('Sem conexão com a internet para atualizar o clima.');
    return lerClimaCacheHoje();
  }

  const hoje = chaveData();
  const cache = lerClimaCache(hoje);
  const modoLocal = cfgAgua?.modoLocal || (cfgAgua?.cidade?.lat != null ? 'cidade' : 'gps');

  const cacheFresco = cache
    && cache.data === hoje
    && (Date.now() - (cache.atualizadoEm || 0) < TTL_MS);

  if (!forcar && cacheFresco) {
    if (modoLocal === 'cidade' && cfgAgua?.cidade) {
      const cLat = arredCoord(cfgAgua.cidade.lat);
      const cLon = arredCoord(cfgAgua.cidade.lon);
      const mesmoLocal = cLat != null && cLon != null
        && Math.abs(cache.lat - cLat) < 0.05
        && Math.abs(cache.lon - cLon) < 0.05;
      if (mesmoLocal) return cache;
    } else {
      return cache;
    }
  }

  if (!forcar && !interativo && consultaSilenciosa) return consultaSilenciosa;

  const minhaSeq = ++seqConsulta;
  const promessa = (async () => {
    try {
      let reg = null;
      if (modoLocal === 'cidade' && cfgAgua?.cidade?.lat != null && cfgAgua?.cidade?.lon != null) {
        reg = await consultarClimaCoords(cfgAgua.cidade.lat, cfgAgua.cidade.lon, cfgAgua.cidade.nome || '', { gravar: false });
      } else {
        if (!interativo && !(await permissaoGPSConcedida())) return cache || null;
        const pos = await obterPosicaoGPS();
        if (!forcar && cacheFresco && Math.abs(cache.lat - pos.lat) < 0.05 && Math.abs(cache.lon - pos.lon) < 0.05) {
          return cache;
        }
        reg = await consultarClimaCoords(pos.lat, pos.lon, '', { gravar: false });
      }
      if (reg && minhaSeq === seqConsulta) gravarClimaNoHistorico(reg);
      return reg;
    } catch (e) {
      if (interativo) throw e;
      return cache || null;
    } finally {
      if (consultaSilenciosa === promessa) consultaSilenciosa = null;
    }
  })();

  if (!forcar && !interativo) consultaSilenciosa = promessa;
  return promessa;
}
