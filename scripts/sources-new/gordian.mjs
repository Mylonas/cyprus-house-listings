// GoGordian (gogordian.com) — Gordian/Altamira-style bank asset manager portal on the Urbaniza platform.
// robots.txt allows crawling; results come from the same JSON endpoint the search page calls
// (POST /buscador/cargarResultados), idGestion=1 = sale, idTipo: 1 land, 2 apartments, 3 houses.
// The JSON carries price, area, planning zone (`zona`), coordinates and photos.
import { sleep, decode, districtOf, num, plotTypeFromText, finish, row, fmtDate, UA } from './_util.mjs';

const ORIGIN = 'https://gogordian.com';
const TIPO = { plot: 1, flat: 2, house: 3 };

async function page(tipo, n) {
  const body = `tipoBuscador=I&latitud=34.7&longitud=33.0&zoom=&latitudMin=&longitudMin=&latitudMax=&longitudMax=&modoBuscador=LS&modoVisualizacionActivo=S&order=6&agruparObranueva01=1&paginaActual=${n}&totalResultados=0&resultadosPorPagina=20&resultadosPorPaginaMosaico=20&resultadosPorPaginaListado=12&limiteResultadosInicio=10&limiteKilometrosInicio=10&obraNueva=0&segundaMano=0&idLanding=19&tipoLanding=1&idGestion=1&idTipo=${tipo}&termino=&idProvincia=-1&idPoblacion=-1&idAgente=&precioDesde=-1&precioHasta=-1&superficieDesde=-1&superficieHasta=-1&habitacionesMin=-1&banosMin=-1&idCampana=-1`;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`${ORIGIN}/buscador/cargarResultados`, {
        method: 'POST', body, signal: AbortSignal.timeout(45000),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA, 'X-Requested-With': 'XMLHttpRequest' },
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) { if (i === 2) throw e; await sleep(1000 * (i + 1)); }
  }
}

export async function scrapeGordian(kind) {
  const rows = [];
  let total = Infinity;
  for (let n = 0; n * 20 < total && n < 100; n++) {
    const j = await page(TIPO[kind], n);
    total = j.totalResultados || 0;
    if (!j.minifichas?.length) break;
    for (const m of j.minifichas) {
      if (m.idGestion !== 1 || m.subasta01 === 1 && m.subastaPasada) continue;
      if (m.precioAConsultar01 || !m.precioGestion) continue;
      const title = decode(m.titulo);
      const img = m.fotos?.[0]?.url;
      const sqm = m.superficie > 0 ? Math.round(m.superficie) : null;
      rows.push(row({
        source: 'Gordian', kind, title, price: Math.round(m.precioGestion),
        location: [...new Set(decode(`${m.poblacion || ''}, ${m.provincia || ''}`).replace(/ Municipality/g, '').split(',').map(x => x.trim()).filter(Boolean))].join(', '),
        district: districtOf(m.provincia), image: img && ORIGIN + img,
        images: (m.fotos || []).map(f => ORIGIN + f.url), link: ORIGIN + m.urlFicha,
        houseSqm: kind === 'plot' ? null : sqm, plotSqm: kind === 'plot' ? sqm : null,
        plotType: kind === 'plot' ? plotTypeFromText(`${m.subtipo} ${title}`) : undefined,
        zone: kind === 'plot' ? m.zona || null : undefined,
        lat: kind === 'plot' ? Number(m.latitud) || null : undefined, lng: kind === 'plot' ? Number(m.longitud) || null : undefined,
        beds: m.nHabitaciones || null, baths: m.nBanos || null, ref: m.referencia,
      }));
    }
    await sleep(300);
  }
  return finish(rows);
}
