'use client';

import dynamic from 'next/dynamic';
import { useMemo } from 'react';
import { useSimilarBands, type SimilarStatus } from '@/api/hooks';
import type { Genre, Recommendation } from '@/types/api';
import Loader from '@/components/ui/Loader';

const SimilarityGraph = dynamic(
  () => import('@/components/visual/SimilarityGraph'),
  {
    ssr: false,
    loading: () => <Loader text="Initialisation du graphe..." />,
  }
);

interface Props {
  sourceBand: {
    band_id: number;
    name: string;
    genre: Genre;
    country: string;
  };
}

/**
 * Contrat de réponse de /api/similar/[bandId] après Phase 1 :
 * - match : score normalisé 0–1 (déjà calculé côté API)
 * - genre / country : toujours présents (fallback côté serveur)
 * - band_id : ID Supabase si catalogué, null sinon
 */
interface ResolvedSimilarBand {
  name: string;
  match: number;
  image_url: string | null;
  url: string | null;
  band_id: number | null;
  country: string;
  genre: string;
  is_cataloged: boolean;
}

/** Message humain pour chaque état dégradé (Phase 3). */
const DEGRADED_MESSAGES: Record<string, string> = {
  'degraded-timeout': 'ListenBrainz a mis trop de temps à répondre.',
  'degraded-rate-limit':
    'ListenBrainz limite temporairement les requêtes. Réessayez dans quelques instants.',
  'degraded-upstream': 'ListenBrainz a renvoyé une erreur.',
  'degraded-network': 'Impossible de joindre ListenBrainz.',
};

export default function GraphClient({ sourceBand }: Props) {
  const { data, isLoading, error, refetch, isFetching } = useSimilarBands(sourceBand.band_id);

  const status: SimilarStatus = data?.status ?? 'unknown';
  const isDegraded = status.startsWith('degraded');

  const { recommendations, stats } = useMemo(() => {
    if (!data?.similar || data.similar.length === 0) {
      return { recommendations: [] as Recommendation[], stats: { total: 0, cataloged: 0 } };
    }

    const similar = data.similar as ResolvedSimilarBand[];
    const cataloged = similar.filter((s) => s.is_cataloged).length;

    const recommendations: Recommendation[] = similar.map((artist, index) => ({
      // band_id négatif = non catalogué (convention pour garder une clé numérique unique)
      band_id: artist.band_id ?? -(index + 1),
      name: artist.name,
      // genre toujours présent côté API, mais fallback sur le genre source par sécurité
      genre: (artist.genre as Genre) || sourceBand.genre,
      genre_pillar: undefined,
      country: artist.country || 'Unknown',
      similarity_score: artist.match, // déjà normalisé 0–1 côté API
      image_url: artist.image_url,
    }));

    return {
      recommendations,
      stats: { total: similar.length, cataloged },
    };
  }, [data, sourceBand.genre]);

  if (isLoading) {
    return <Loader text="Analyse des similarités via ListenBrainz..." />;
  }

  if (error) {
    return (
      <div className="metal-card p-8 text-center">
        <div className="text-5xl mb-3">⚠️</div>
        <h3 className="font-serif text-xl mb-2 text-metal-rust">Analyse indisponible</h3>
        <p className="text-gray-400 mb-5">Le service de similarité n’a pas répondu correctement.</p>
        <button
          onClick={() => refetch()}
          disabled={isFetching}
          className="metal-button disabled:opacity-50"
        >
          {isFetching ? 'Nouvelle tentative…' : '↻ Réessayer'}
        </button>
      </div>
    );
  }

  // ── État dégradé : panne Labs distinguée d'un vrai "aucun résultat" ──
  if (isDegraded) {
    return (
      <div className="metal-card p-8 text-center">
        <div className="text-5xl mb-3">📡</div>
        <h3 className="font-serif text-xl mb-2 text-metal-rust">
          Service de similarité indisponible
        </h3>
        <p className="text-gray-400 mb-5">
          {DEGRADED_MESSAGES[status] ?? 'Le service de similarité est temporairement indisponible.'}
        </p>
        <button
          onClick={() => refetch()}
          disabled={isFetching}
          className="metal-button disabled:opacity-50"
        >
          {isFetching ? 'Nouvelle tentative…' : '↻ Réessayer'}
        </button>
      </div>
    );
  }

  if (recommendations.length === 0) {
    const noMbid = status === 'empty-no-mbid';
    return (
      <div className="metal-card p-8 text-center">
        <div className="text-5xl mb-3">🔍</div>
        <h3 className="font-serif text-xl mb-2 text-metal-rust">Aucun groupe similaire</h3>
        <p className="text-gray-400">
          {noMbid ? (
            <>
              Ce groupe n’a pas d’identifiant MusicBrainz, nécessaire au calcul des similarités.
            </>
          ) : (
            <>
              ListenBrainz n’a pas identifié de groupes similaires pour{' '}
              <span className="text-metal-fire font-semibold">{sourceBand.name}</span>.
            </>
          )}
        </p>
      </div>
    );
  }

  const coveragePercent = Math.round((stats.cataloged / stats.total) * 100);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-center gap-3 text-xs">
        <div className="flex items-center gap-2 text-gray-500">
          <span>🎯</span>
          <span>{stats.total} groupes similaires</span>
        </div>
        <div className="flex items-center gap-2 text-gray-500">
          <span>📚</span>
          <span>
            <span className="text-metal-fire font-bold">{stats.cataloged}</span>
            /{stats.total} catalogués ({coveragePercent}%)
          </span>
        </div>
        <div
          className="text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border"
          style={{
            color: '#1db954',
            borderColor: '#1db95460',
            backgroundColor: '#1db95415',
          }}
        >
          Source : ListenBrainz
        </div>
      </div>

      {stats.cataloged < stats.total && (
        <div className="flex items-center justify-center gap-4 text-[10px] text-gray-500">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-metal-fire"></span>
            <span>Catalogué (cliquable)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-gray-600"></span>
            <span>Non catalogué</span>
          </div>
        </div>
      )}

      <SimilarityGraph
        sourceBand={{
          id: sourceBand.band_id,
          name: sourceBand.name,
          genre: sourceBand.genre,
          country: sourceBand.country,
        }}
        recommendations={recommendations}
        height={600}
      />
    </div>
  );
}
