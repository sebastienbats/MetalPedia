import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

// Cache ISR : 1 heure (les similarités ListenBrainz sont stables)
export const revalidate = 3600;

// ═══════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════

interface LBSimilarArtist {
  artist_mbid: string;
  name: string;
  score?: number; // compteur brut de co-occurrences (non borné)
}

interface LBResponseRow {
  similar_artists?: LBSimilarArtist[];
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

const DEFAULT_ALGORITHM =
  'session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30';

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

    // Regrouper par nom (lowercase) et garder le plus populaire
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
// FETCH LISTENBRAINS LABS (similar-artists)
// ═══════════════════════════════════════════════════════════
async function fetchListenBrainzSimilar(mbid: string): Promise<LBSimilarArtist[]> {
  const algorithm = process.env.LB_SIMILAR_ALGORITHM ?? DEFAULT_ALGORITHM;
  const url =
    `https://labs.api.listenbrainz.org/similar-artists` +
    `?artist_mbids=${encodeURIComponent(mbid)}` +
    `&algorithm=${encodeURIComponent(algorithm)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          process.env.MUSIC_APP_USER_AGENT ??
          'MetalExplorer/1.0 (ListenBrainz similarity integration)',
        Accept: 'application/json',
      },
      next: { revalidate: 60 * 60 * 24 * 7 }, // dataset stable → cache 7j
    });

    if (!res.ok) {
      console.warn(`[Similar] ListenBrainz HTTP ${res.status} pour MBID ${mbid}`);
      return [];
    }

    const data = (await res.json()) as LBResponseRow[];
    const artists = Array.isArray(data) ? data[0]?.similar_artists ?? [] : [];

    if (artists.length === 0) {
      console.warn(`[Similar] Dataset vide pour MBID ${mbid} (algo: ${algorithm})`);
    }
    return artists;
  } catch (err) {
    console.warn(`[Similar] Erreur fetch ListenBrainz pour MBID ${mbid}:`, err);
    return [];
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
    return NextResponse.json({ error: 'Invalid band ID' }, { status: 400 });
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
      return NextResponse.json({ error: 'Band not found' }, { status: 404 });
    }

    if (!band.mbid) {
      console.warn(`[Similar] Groupe ID ${id} (${band.name}) sans MBID.`);
      return NextResponse.json({ similar: [] }, { status: 200 });
    }

    // 2. Artistes similaires via ListenBrainz Labs
    const rawArtists = await fetchListenBrainzSimilar(band.mbid);
    if (rawArtists.length === 0) {
      return NextResponse.json({ similar: [] }, { status: 200 });
    }

    // 3. Dédupliquer par MBID + exclure le groupe source
    const seen = new Set<string>();
    const artists = rawArtists.filter((a) => {
      if (!a?.artist_mbid || a.artist_mbid === band.mbid || seen.has(a.artist_mbid)) {
        return false;
      }
      seen.add(a.artist_mbid);
      return true;
    });

    const similarMbids = [...seen];
    if (similarMbids.length === 0) {
      return NextResponse.json({ similar: [] }, { status: 200 });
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

    return NextResponse.json(
      { similar: top },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=7200',
        },
      }
    );
  } catch (err) {
    console.error('[Similar] Erreur globale:', err);
    return NextResponse.json({ similar: [] }, { status: 200 });
  }
}
