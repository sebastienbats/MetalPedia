import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

// ═══════════════════════════════════════════════════════════
// PHASE 3 — Durcissement de l'appel ListenBrainz Labs
// ═══════════════════════════════════════════════════════════
// ⚠️ Pas de `export const revalidate` : il mettrait en cache les
//    réponses dégradées (panne Labs) au niveau route.
//    Le cache est géré à deux niveaux :
//    1. Data Cache Next sur le fetch LB (next.revalidate = 7j, partagé)
//    2. Cache-Control par réponse (s-maxage si OK, no-store si dégradé)
//
// ✅ CORRECTIF : l'endpoint JSON est /similar-artists/json.
//    Sans /json, l'API renvoie le viewer HTML → res.json() plante.
//    La réponse JSON est un tableau PLAT : [{ artist_mbid, name, score, ... }]
// ═══════════════════════════════════════════════════════════

const DEFAULT_ALGORITHM =
  'session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30';

const LB_TIMEOUT_MS = 8000;
const MBID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CACHE_OK = 'public, s-maxage=3600, stale-while-revalidate=7200';
const CACHE_EMPTY = 'public, s-maxage=600, stale-while-revalidate=1200';
const CACHE_DEGRADED = 'no-store';

// ═══════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════

/** Item renvoyé par /similar-artists/json (tableau plat). */
interface LBSimilarArtist {
  artist_mbid: string;
  name: string;
  score?: number; // compteur brut de co-occurrences (non borné)
}

interface SourceBand {
  mbid: string | null;
  name: string;
  genre: string | null;
  country: string | null;
}

interface CatalogBand {
  id: number;
  name: string;
  mbid: string | null;
  genre: string | null;
  country: string | null;
  image_url: string | null;
  listeners: number | null;
}

interface ResolvedBandInfo {
  id: number;
  country: string | null;
  genre: string | null;
  image_url: string | null;
  mbid: string | null;
}

interface ResolvedSimilarBand {
  name: string;
  match: number; // ✅ normalisé 0–1
  image_url: string | null;
  url: string | null;
  band_id: number | null;
  country: string;
  genre: string;
  is_cataloged: boolean;
}

type SimilarStatus =
  | 'ok'
  | 'empty-no-mbid'
  | 'empty-upstream'
  | 'degraded-timeout'
  | 'degraded-rate-limit'
  | 'degraded-upstream'
  | 'degraded-network';

interface LBFetchResult {
  artists: LBSimilarArtist[];
  status: SimilarStatus;
  retryAfter?: string | null;
}

// ═══════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

function toResolvedInfo(band: CatalogBand): ResolvedBandInfo {
  return {
    id: band.id,
    country: band.country,
    genre: band.genre,
    image_url: band.image_url,
    mbid: band.mbid,
  };
}

/** Réponse JSON avec en-tête de diagnostic + cache adapté au statut. */
function respond(
  similar: ResolvedSimilarBand[],
  status: SimilarStatus,
  extraHeaders?: Record<string, string>
) {
  const cache =
    status === 'ok'
      ? CACHE_OK
      : status.startsWith('degraded')
        ? CACHE_DEGRADED
        : CACHE_EMPTY;

  return NextResponse.json(
    { similar },
    {
      headers: {
        'Cache-Control': cache,
        'X-Similar-Status': status,
        ...extraHeaders,
      },
    }
  );
}

// ═══════════════════════════════════════════════════════════
// RÉSOLUTION BATCH PAR NOM (fallback insensible à la casse)
// ═══════════════════════════════════════════════════════════
// ⚠️ Supabase ne supporte PAS .in('lower(name)', ...)
// On utilise .or() avec ilike. En cas de doublons, on garde le plus populaire.
async function resolveBandIds(names: string[]): Promise<Map<string, ResolvedBandInfo>> {
  const result = new Map<string, ResolvedBandInfo>();
  const uniqueNames = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  if (uniqueNames.length === 0) return result;

  try {
    const orCondition = uniqueNames
      .map((n) => `name.ilike.${n.replace(/[,()]/g, ' ').trim()}`)
      .join(',');

    const { data, error } = await (supabase as any)
      .from('bands')
      .select('id, name, mbid, country, genre, image_url, listeners')
      .or(orCondition);

    if (error) {
      console.error('[Similar] Batch resolution error:', error.message);
      return result;
    }

    const rows = (data ?? []) as CatalogBand[];
    if (rows.length === 0) return result;

    const byName = new Map<string, CatalogBand>();
    for (const band of rows) {
      const key = band.name.toLowerCase();
      const existing = byName.get(key);
      if (!existing || (band.listeners ?? 0) > (existing.listeners ?? 0)) {
        byName.set(key, band);
      }
    }

    for (const [key, band] of byName) {
      result.set(key, toResolvedInfo(band));
    }
    return result;
  } catch (err) {
    console.error('[Similar] Exception in resolveBandIds:', err);
    return result;
  }
}

// ═══════════════════════════════════════════════════════════
// FETCH LISTENBRAINS LABS — endpoint JSON + durci (Phase 3)
// ═══════════════════════════════════════════════════════════
async function fetchListenBrainzSimilar(mbid: string): Promise<LBFetchResult> {
  const algorithm = process.env.LB_SIMILAR_ALGORITHM ?? DEFAULT_ALGORITHM;

  // ✅ /json : sans ce suffixe, l'API renvoie le viewer HTML (pas du JSON)
  const url =
    `https://labs.api.listenbrainz.org/similar-artists/json` +
    `?artist_mbids=${encodeURIComponent(mbid)}` +
    `&algorithm=${encodeURIComponent(algorithm)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LB_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          process.env.MUSIC_APP_USER_AGENT ??
          'MetalExplorer/1.0 (ListenBrainz similarity integration)',
        Accept: 'application/json',
      },
      // Data Cache partagé : le dataset LB est stable, on le garde 7 jours.
      // En cas d'échec de revalidation, Next sert la valeur stale précédente.
      next: { revalidate: 60 * 60 * 24 * 7 },
    });

    // ── 429 : rate-limit → dégradé, non caché, on relaie Retry-After ──
    if (res.status === 429) {
      const retryAfter = res.headers.get('Retry-After');
      console.warn(`[Similar][RATE-LIMIT] 429 pour MBID ${mbid} — Retry-After: ${retryAfter ?? 'n/a'}`);
      return { artists: [], status: 'degraded-rate-limit', retryAfter };
    }

    // ── 404 : souvent un algorithme obsolète (drift du dataset) ──
    if (res.status === 404) {
      console.warn(`[Similar][DRIFT] 404 pour MBID ${mbid} — algorithme "${algorithm}" probablement obsolète`);
      return { artists: [], status: 'degraded-upstream' };
    }

    // ── Autres erreurs HTTP (5xx, etc.) → dégradé, non caché ──
    if (!res.ok) {
      console.warn(`[Similar][UPSTREAM] HTTP ${res.status} pour MBID ${mbid}`);
      return { artists: [], status: 'degraded-upstream' };
    }

    // ✅ Réponse = tableau PLAT d'artistes : [{ artist_mbid, name, score, ... }]
    const data = (await res.json()) as LBSimilarArtist[];
    const artists = Array.isArray(data) ? data : [];

    // ── 200 mais vide : possible drift ou groupe de niche ──
    if (artists.length === 0) {
      console.warn(`[Similar][DRIFT] Dataset vide pour MBID ${mbid} (algo: ${algorithm})`);
      return { artists: [], status: 'empty-upstream' };
    }

    return { artists, status: 'ok' };
  } catch (err) {
    // ── Timeout (AbortError) vs erreur réseau / parsing ──
    if (err instanceof Error && err.name === 'AbortError') {
      console.warn(`[Similar][TIMEOUT] Labs > ${LB_TIMEOUT_MS}ms pour MBID ${mbid}`);
      return { artists: [], status: 'degraded-timeout' };
    }
    console.warn(`[Similar][NETWORK] Erreur fetch pour MBID ${mbid}:`, err);
    return { artists: [], status: 'degraded-network' };
  } finally {
    clearTimeout(timer);
  }
}

// ═══════════════════════════════════════════════════════════
// ROUTE PRINCIPALE  —  dossier [bandId] ⇒ clé de params = bandId
// ═══════════════════════════════════════════════════════════
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ bandId: string }> }
) {
  const { bandId } = await params;
  const id = parseInt(bandId, 10);

  if (!Number.isFinite(id) || id <= 0) {
    return NextResponse.json(
      { error: 'Invalid band ID' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  try {
    // 1. Groupe source (mbid + genre + pays pour les fallbacks)
    const { data: sourceData, error: sourceError } = await supabase
      .from('bands')
      .select('mbid, name, genre, country')
      .eq('id', id)
      .single();

    const band = sourceData as SourceBand | null;

    if (sourceError || !band) {
      return NextResponse.json(
        { error: 'Band not found' },
        { status: 404, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (!band.mbid || !MBID_RE.test(band.mbid)) {
      console.warn(`[Similar] Groupe ID ${id} (${band.name}) sans MBID valide.`);
      return respond([], 'empty-no-mbid');
    }

    // 2. Artistes similaires via ListenBrainz Labs (endpoint JSON)
    const lb = await fetchListenBrainzSimilar(band.mbid);

    if (lb.status !== 'ok') {
      const extra: Record<string, string> = {};
      if (lb.retryAfter) extra['Retry-After'] = lb.retryAfter;
      // Dégradé → no-store (ne pas figer une panne en cache)
      return respond([], lb.status, extra);
    }

    // 3. Dédupliquer par MBID + exclure le groupe source
    const seen = new Set<string>();
    const artists = lb.artists.filter((a) => {
      if (!a?.artist_mbid || a.artist_mbid === band.mbid || seen.has(a.artist_mbid)) {
        return false;
      }
      seen.add(a.artist_mbid);
      return true;
    });

    const similarMbids = [...seen];
    if (similarMbids.length === 0) {
      return respond([], 'empty-upstream');
    }

    // 4. Résolution primaire par MBID (1 requête SQL)
    const { data: catalogData, error: catalogError } = await supabase
      .from('bands')
      .select('id, name, mbid, genre, country, image_url, listeners')
      .in('mbid', similarMbids);

    if (catalogError) {
      console.error('[Similar] Erreur résolution MBID:', catalogError);
    }

    const mbidMap = new Map<string, ResolvedBandInfo>();
    for (const row of (catalogData ?? []) as CatalogBand[]) {
      if (row.mbid) mbidMap.set(row.mbid, toResolvedInfo(row));
    }

    // 5. Fallback par nom pour les artistes non résolus par MBID
    const unmatchedNames = artists
      .filter((a) => !mbidMap.has(a.artist_mbid))
      .map((a) => a.name);
    const nameMap = await resolveBandIds(unmatchedNames);

    // 6. Normalisation 0–1 + enrichissement (genre jamais undefined)
    const maxScore = Math.max(
      1,
      ...artists.map((a) => (Number.isFinite(a.score) ? a.score! : 0))
    );

    const similar: ResolvedSimilarBand[] = [];
    for (const artist of artists) {
      const resolved =
        mbidMap.get(artist.artist_mbid) ?? nameMap.get(artist.name.toLowerCase());

      // Exclure le groupe source s'il se retrouve via le nom
      if (resolved && resolved.id === id) continue;

      const raw = Number.isFinite(artist.score) ? artist.score! : 0;

      similar.push({
        name: artist.name,
        match: clamp01(raw / maxScore),
        image_url: resolved?.image_url ?? null,
        url: resolved ? `/band/${resolved.id}` : null,
        band_id: resolved?.id ?? null,
        country: resolved?.country ?? 'Unknown',
        genre: resolved?.genre ?? band.genre ?? 'Heavy Metal',
        is_cataloged: Boolean(resolved),
      });
    }

    similar.sort((a, b) => b.match - a.match);
    const top = similar.slice(0, 20);

    // 📊 Stats debug
    const cataloged = top.filter((s) => s.is_cataloged).length;
    console.log(`[Similar] ${band.name}: ${cataloged}/${top.length} groupes catalogués`);

    return respond(top, 'ok', {
      'X-Similar-Algorithm': process.env.LB_SIMILAR_ALGORITHM ?? DEFAULT_ALGORITHM,
    });
  } catch (err) {
    console.error('[Similar] Erreur globale:', err);
    // Erreur inattendue (ex: Supabase down) → dégradé non caché
    return respond([], 'degraded-network');
  }
}
