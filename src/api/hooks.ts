import { useQuery, UseQueryOptions } from '@tanstack/react-query';
import type { BandDetail, BandSearchResult, Album, BandMember } from '@/types/api';
import type { AudioFeaturesResponse } from '@/lib/audio/audioMetrics';

const API_BASE = '/api';

// ═══════════════════════════════════════════════════════════
// QUERY KEYS
// ═══════════════════════════════════════════════════════════
export const QUERY_KEYS = {
  band: (id: number) => ['band', id] as const,
  bandsByGenre: (genre: string) => ['bands', 'genre', genre] as const,
  searchBands: (query: string) => ['bands', 'search', query] as const,
  audioFeatures: (bandId: number) => ['audio-features', bandId] as const,
  similarBands: (bandId: number) => ['similar-bands', bandId] as const,
};

// ═══════════════════════════════════════════════════════════
// TYPE DE RÉPONSE COMPLET POUR BANDE DÉTAILLÉE
// ═══════════════════════════════════════════════════════════
export interface BandDetailResponse {
  band: BandDetail;
  albums: Album[];
  members: BandMember[];
}

// ═══════════════════════════════════════════════════════════
// GROUPES SIMILAIRES (ListenBrainz Labs + résolution Supabase)
// ═══════════════════════════════════════════════════════════
export interface SimilarBand {
  name: string;
  /** Score normalisé 0–1 (calculé côté API) */
  match: number;
  image_url: string | null;
  url: string | null;
  band_id: number | null;
  country?: string;
  genre?: string;
  is_cataloged: boolean;
}

/**
 * Statut renvoyé par la route via l'en-tête X-Similar-Status (Phase 3).
 * - ok                  : résultats disponibles
 * - empty-no-mbid       : groupe sans identifiant MusicBrainz
 * - empty-upstream      : ListenBrainz n'a rien renvoyé (niche / drift)
 * - degraded-*          : panne Labs (timeout, rate-limit, upstream, réseau)
 * - unknown             : en-tête absent (route non migrée → rétrocompatible)
 */
export type SimilarStatus =
  | 'ok'
  | 'empty-no-mbid'
  | 'empty-upstream'
  | 'degraded-timeout'
  | 'degraded-rate-limit'
  | 'degraded-upstream'
  | 'degraded-network'
  | 'unknown';

export interface SimilarBandsResponse {
  similar: SimilarBand[];
  status: SimilarStatus;
}

// ═══════════════════════════════════════════════════════════
// HOOKS DE RECHERCHE
// ═══════════════════════════════════════════════════════════

export function useSearchBands(
  query: string,
  options?: Omit<UseQueryOptions<BandSearchResult[]>, 'queryKey' | 'queryFn'>
) {
  return useQuery({
    queryKey: QUERY_KEYS.searchBands(query),
    queryFn: async () => {
      if (!query.trim()) return [];
      const res = await fetch(`${API_BASE}/search?q=${encodeURIComponent(query)}`);
      if (!res.ok) throw new Error('Search failed');
      return res.json();
    },
    enabled: query.trim().length > 0,
    staleTime: 5 * 60 * 1000,
    ...options,
  });
}

export function useBandsByGenre(
  genre: string,
  options?: Omit<UseQueryOptions<BandSearchResult[]>, 'queryKey' | 'queryFn'>
) {
  return useQuery({
    queryKey: QUERY_KEYS.bandsByGenre(genre),
    queryFn: async () => {
      const res = await fetch(`${API_BASE}/search?genre=${encodeURIComponent(genre)}`);
      if (!res.ok) throw new Error('Failed to fetch bands');
      return res.json();
    },
    staleTime: 30 * 60 * 1000,
    ...options,
  });
}

// ═══════════════════════════════════════════════════════════
// HOOK BANDE DÉTAILLÉE (avec albums + membres)
// ═══════════════════════════════════════════════════════════

export function useBandDetails(
  bandId: number | undefined,
  options?: Omit<UseQueryOptions<BandDetailResponse>, 'queryKey' | 'queryFn'>
) {
  return useQuery({
    queryKey: QUERY_KEYS.band(bandId!),
    queryFn: async () => {
      const res = await fetch(`${API_BASE}/bands/${bandId}`);
      if (!res.ok) throw new Error('Band not found');
      return res.json();
    },
    enabled: !!bandId,
    staleTime: 60 * 60 * 1000,
    ...options,
  });
}

// ═══════════════════════════════════════════════════════════
// HOOKS AUDIO & SIMILARITÉ
// ═══════════════════════════════════════════════════════════

/**
 * Récupère les métriques audio d'un groupe via /api/audio-features.
 * La source et les fallbacks sont résolus côté serveur.
 * Cache 1h (données stables pour un groupe donné).
 */
export function useAudioFeatures(
  bandId: number | undefined,
  options?: Omit<UseQueryOptions<AudioFeaturesResponse>, 'queryKey' | 'queryFn'>
) {
  return useQuery({
    queryKey: QUERY_KEYS.audioFeatures(bandId!),
    queryFn: async () => {
      const res = await fetch(`${API_BASE}/audio-features/${bandId}`);
      if (!res.ok) throw new Error('Audio features not found');
      return res.json();
    },
    enabled: !!bandId,
    staleTime: 60 * 60 * 1000,
    ...options,
  });
}

/**
 * Récupère les groupes similaires via l'endpoint Next.js
 * (ListenBrainz Labs + croisement Supabase pour la résolution des IDs).
 *
 * Lit l'en-tête X-Similar-Status (Phase 3) pour distinguer :
 *   OK / vide / dégradé. Le statut est exposé dans `data.status`.
 *
 * - throw sur !res.ok (400/404) → l'UI affiche l'état erreur + Réessayer.
 * - Les réponses dégradées (200 + degraded-*) ne sont pas cachées côté
 *   serveur (no-store) ; le bouton Réessayer repart donc sur un appel frais.
 *
 * Cache client 1h.
 */
export function useSimilarBands(
  bandId: number | undefined,
  options?: Omit<UseQueryOptions<SimilarBandsResponse>, 'queryKey' | 'queryFn'>
) {
  return useQuery({
    queryKey: QUERY_KEYS.similarBands(bandId!),
    queryFn: async () => {
      const res = await fetch(`${API_BASE}/similar/${bandId}`);
      if (!res.ok) throw new Error(`Similar bands failed (${res.status})`);

      const status = (res.headers.get('X-Similar-Status') ?? 'unknown') as SimilarStatus;
      const body = await res.json();

      return {
        similar: (body?.similar ?? []) as SimilarBand[],
        status,
      };
    },
    enabled: !!bandId,
    staleTime: 60 * 60 * 1000,
    retry: 1,
    ...options,
  });
}
