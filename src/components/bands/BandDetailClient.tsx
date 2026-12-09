'use client';

import { useState, useMemo, useEffect, useRef } from 'react';
import Image from 'next/image';
import { useGamificationStore } from '@/stores/gamificationStore';
import { useStatsStore } from '@/stores/statsStore';
import type { BandDetail, Album, BandMember, GamificationPillar } from '@/types/api';
import { PILLAR_METADATA } from '@/types/api';
import Loader from '@/components/ui/Loader';
import FavoriteButton from '@/components/bands/FavoriteButton';
import ConcertsWidget from '@/components/widgets/ConcertsWidget';
import ReviewList from '@/components/reviews/ReviewList';
import GraphClient from '@/components/graph/GraphClient';
import SyncedLyricsViewer, { parseLrc, type LyricLine } from '@/components/ui/SyncedLyricsViewer';

// ═══════════════════════════════════════════════════════════
// TYPES & TRI NATUREL DES PISTES
// ═══════════════════════════════════════════════════════════
interface TrackData {
  id?: number;
  position: string | null;
  title: string;
  duration: string | null;
}

/**
 * Trie un tableau de pistes par ordre naturel.
 * Gère correctement les positions numériques ("1", "2", "10")
 * et alphanumériques ("A1", "A2", "B1", "B2").
 *
 * L'option `numeric: true` de localeCompare détecte les nombres
 * dans les chaînes et les compare comme des valeurs numériques.
 */
function sortTracksNaturally(tracks: TrackData[]): TrackData[] {
  return [...tracks].sort((a, b) => {
    const posA = a.position || '';
    const posB = b.position || '';
    return posA.localeCompare(posB, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  });
}

// ═══════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════
interface Props {
  band: BandDetail;
  albums?: Album[];
  members?: BandMember[];
}

function formatYearsActive(member: BandMember): string {
  if (member.begin_date && member.end_date) {
    return `${member.begin_date} - ${member.end_date}`;
  }
  if (member.begin_date) {
    return `${member.begin_date} - présent`;
  }
  if (member.end_date) {
    return `? - ${member.end_date}`;
  }
  return 'Années inconnues';
}

// ═══════════════════════════════════════════════════════════
// COMPOSANT PRINCIPAL
// ═══════════════════════════════════════════════════════════
export default function BandDetailClient({
  band,
  albums = [],
  members = []
}: Props) {
  const recordGamificationView = useGamificationStore((state) => state.recordView);
  const recordStatsView = useStatsStore((state) => state.recordView);

  const [activeTab, setActiveTab] = useState<'about' | 'albums' | 'members' | 'reviews' | 'similar'>('about');
  const [isMounted, setIsMounted] = useState(false);
  const [bandImageError, setBandImageError] = useState(false);
  const [albumImageErrors, setAlbumImageErrors] = useState<Set<number>>(new Set());
  const [isImageModalOpen, setIsImageModalOpen] = useState(false);
  const [selectedAlbum, setSelectedAlbum] = useState<Album | null>(null);

  // États pour la traduction
  const [isTranslating, setIsTranslating] = useState(false);
  const [translatedBio, setTranslatedBio] = useState<string | null>(null);
  const [currentLang, setCurrentLang] = useState<'fr' | 'en'>(
    band.bio_lang === 'fr' ? 'fr' : 'en'
  );

  // États pour la tracklist de l'album sélectionné
  const [albumTracks, setAlbumTracks] = useState<TrackData[]>([]);
  const [isLoadingTracks, setIsLoadingTracks] = useState(false);

  // États pour la piste sélectionnée + paroles (LRCLIB)
  const [selectedTrack, setSelectedTrack] = useState<TrackData | null>(null);
  const [lyrics, setLyrics] = useState<LyricLine[]>([]);
  const [isLoadingLyrics, setIsLoadingLyrics] = useState(false);
  const [lyricsError, setLyricsError] = useState<string | null>(null);

  // 🆕 États pour l'audio de la piste sélectionnée (API Piped)
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isSearchingAudio, setIsSearchingAudio] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [audioInfo, setAudioInfo] = useState<{
    title?: string;
    videoId?: string;
    quality?: string;
    codec?: string;
  } | null>(null);

  const audioRef = useRef<HTMLAudioElement>(null);

  // Tri naturel des pistes mémorisé
  const sortedTracks = useMemo(
    () => sortTracksNaturally(albumTracks),
    [albumTracks]
  );

  const pillarMeta = PILLAR_METADATA[band.genre_pillar as GamificationPillar] || PILLAR_METADATA['Heavy Metal'];

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (isMounted && band?.id) {
      recordGamificationView({
        id: band.id,
        name: band.name,
        genre: band.genre,
        genre_pillar: band.genre_pillar,
        country: band.country,
        formed: band.formed,
        listeners: band.listeners,
        status: band.status,
        biography: band.biography,
      });

      recordStatsView({
        id: band.id,
        name: band.name,
        genre: band.genre,
        country: band.country,
      });
    }
  }, [isMounted, band?.id, recordGamificationView, recordStatsView]);

  // ═══════════════════════════════════════════════════════════
  // RÉCUPÉRATION DES TRACKS QUAND UN ALBUM EST SÉLECTIONNÉ
  // ═══════════════════════════════════════════════════════════
  useEffect(() => {
    if (selectedAlbum) {
      setIsLoadingTracks(true);
      setAlbumTracks([]);
      // Réinitialisation complète de la piste / paroles / audio
      setSelectedTrack(null);
      setLyrics([]);
      setLyricsError(null);
      setAudioUrl(null);
      setAudioError(null);
      setAudioInfo(null);

      fetch(`/api/albums/${selectedAlbum.id}/tracks`)
        .then(res => res.json())
        .then(data => {
          setAlbumTracks(data.tracks || []);
        })
        .catch(err => console.error('Erreur chargement tracks:', err))
        .finally(() => setIsLoadingTracks(false));
    }
  }, [selectedAlbum]);

  // ═══════════════════════════════════════════════════════════
  // RÉCUPÉRATION DES PAROLES (LRCLIB) QUAND UNE PISTE EST CHOISIE
  // ═══════════════════════════════════════════════════════════
  useEffect(() => {
    if (selectedTrack && selectedAlbum) {
      setIsLoadingLyrics(true);
      setLyrics([]);
      setLyricsError(null);

      const params = new URLSearchParams({
        artist: band.name,
        track: selectedTrack.title,
        album: selectedAlbum.title,
      });

      fetch(`/api/lyrics?${params.toString()}`)
        .then(async (res) => {
          if (!res.ok) {
            if (res.status === 404) {
              setLyricsError('Paroles non disponibles pour cette piste');
            } else {
              setLyricsError('Erreur lors du chargement des paroles');
            }
            return;
          }
          const data = await res.json();

          if (data.syncedLyrics) {
            setLyrics(parseLrc(data.syncedLyrics));
          } else if (data.plainLyrics) {
            // Fallback : paroles simples non synchronisées
            setLyrics([{ time: 0, text: data.plainLyrics }]);
          } else {
            setLyricsError('Aucune parole disponible pour cette piste');
          }
        })
        .catch(err => {
          console.error('Erreur chargement paroles:', err);
          setLyricsError('Erreur de connexion');
        })
        .finally(() => setIsLoadingLyrics(false));
    }
  }, [selectedTrack, selectedAlbum, band.name]);

  // ═══════════════════════════════════════════════════════════
  // HELPERS IMAGES / STATUT / TABS
  // ═══════════════════════════════════════════════════════════
  const handleBandImageError = () => setBandImageError(true);
  const handleAlbumImageError = (albumId: number) => {
    setAlbumImageErrors(prev => new Set(prev).add(albumId));
  };

  const hasValidBandImage = isMounted &&
    !bandImageError &&
    band.image_url &&
    typeof band.image_url === 'string' &&
    band.image_url.trim() !== '';

  const statusConfig = useMemo(() => {
    const configs: Record<string, { label: string; icon: string; color: string }> = {
      'Active': { label: 'Actif', icon: '🟢', color: 'text-green-500' },
      'On hold': { label: 'En pause', icon: '🟡', color: 'text-yellow-500' },
      'Split-up': { label: 'Séparé', icon: '🔴', color: 'text-red-500' },
      'Unknown': { label: 'Inconnu', icon: '❓', color: 'text-gray-500' },
    };
    const statusKey = (band.status && band.status in configs) ? band.status : 'Unknown';
    return configs[statusKey];
  }, [band.status]);

  const tabs = useMemo(() => [
    { id: 'about', label: 'Biographie' },
    { id: 'albums', label: `Discographie (${albums.length})` },
    { id: 'members', label: `Membres (${members.length})` },
    { id: 'reviews', label: 'Avis' },
    { id: 'similar', label: 'Groupes similaires 🕸️' },
  ], [albums.length, members.length]);

  // ═══════════════════════════════════════════════════════════
  // TRADUCTION DE LA BIOGRAPHIE
  // ═══════════════════════════════════════════════════════════
  const handleTranslate = async () => {
    if (!band.biography) return;
    setIsTranslating(true);
    try {
      const targetLang = currentLang === 'fr' ? 'en' : 'fr';
      const res = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: band.biography,
          source: currentLang,
          target: targetLang
        }),
      });
      const data = await res.json();
      if (data.translatedText) {
        setTranslatedBio(data.translatedText);
        setCurrentLang(targetLang);
      } else {
        console.error('Erreur de traduction:', data.error);
      }
    } catch (err) {
      console.error('Erreur réseau lors de la traduction:', err);
    } finally {
      setIsTranslating(false);
    }
  };

  // ═══════════════════════════════════════════════════════════
  // 🆕 FERMETURE / RÉINITIALISATION DU LECTEUR
  // ═══════════════════════════════════════════════════════════
  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  };

  const resetTrackSelection = () => {
    stopAudio();
    setSelectedTrack(null);
    setLyrics([]);
    setLyricsError(null);
    setAudioUrl(null);
    setAudioError(null);
    setAudioInfo(null);
  };

  const closeAlbumModal = () => {
    stopAudio();
    setSelectedAlbum(null);
    setSelectedTrack(null);
    setAudioUrl(null);
    setAudioError(null);
    setAudioInfo(null);
  };

  // ═══════════════════════════════════════════════════════════
  // 🆕 CLIC SUR UNE PISTE → PAROLES (LRCLIB) + AUDIO (PIPED)
  // ═══════════════════════════════════════════════════════════
  const handleTrackClick = async (track: TrackData) => {
    // Re-clic sur la même piste → retour à la pochette
    if (selectedTrack?.title === track.title) {
      resetTrackSelection();
      return;
    }

    stopAudio();
    setSelectedTrack(track);
    setAudioUrl(null);
    setAudioError(null);
    setAudioInfo(null);
    setIsSearchingAudio(true);

    try {
      const params = new URLSearchParams({
        artist: band.name,
        track: track.title,
        album: selectedAlbum?.title || '',
      });

      const res = await fetch(`/api/audio?${params.toString()}`);
      const data = await res.json();

      if (res.ok && data.audioUrl) {
        setAudioUrl(data.audioUrl);
        setAudioInfo({
          title: data.title,
          videoId: data.videoId,
          quality: data.quality,
          codec: data.codec,
        });
      } else {
        setAudioError(data.error || 'Audio non disponible pour cette piste');
      }
    } catch (err) {
      console.error('Erreur recherche audio:', err);
      setAudioError('Erreur de connexion lors de la récupération de l\'audio');
    } finally {
      setIsSearchingAudio(false);
    }
  };

  if (!band) {
    return <Loader text="Chargement des détails du groupe..." />;
  }

  return (
    <div className="w-full px-2 py-6 sm:px-4 sm:py-12 space-y-6 sm:space-y-8" suppressHydrationWarning>

      <header className="text-center mb-4 sm:mb-6">
        <h1 className="font-metal text-2xl sm:text-4xl text-metal-fire mb-2">
          Fiche du groupe
        </h1>
      </header>

      {/* ═══════════════════════════════════════════════════ */}
      {/* EN-TÊTE DU GROUPE                                   */}
      {/* ═══════════════════════════════════════════════════ */}
      <div className="metal-card p-3 sm:p-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 p-4 opacity-10 pointer-events-none">
          <span className="text-9xl font-black text-white">{band.name.charAt(0)}</span>
        </div>

        <div className="relative z-10 flex flex-col sm:flex-row gap-4 sm:gap-6 items-start sm:items-center">
          <div
            className={`w-24 h-24 sm:w-40 sm:h-40 rounded-lg overflow-hidden shrink-0 shadow-2xl border border-metal-gray bg-gradient-to-br from-metal-blood to-metal-rust flex items-center justify-center relative ${
              hasValidBandImage ? 'cursor-pointer hover:scale-105 transition-transform duration-300' : ''
            }`}
            suppressHydrationWarning
            onClick={hasValidBandImage ? () => setIsImageModalOpen(true) : undefined}
          >
            <span className="absolute inset-0 flex items-center justify-center text-3xl sm:text-5xl font-black text-white drop-shadow-lg z-0">
              {band.name.substring(0, 2).toUpperCase()}
            </span>

            {hasValidBandImage && (
              <>
                <Image
                  src={band.image_url!}
                  alt={`Photo de ${band.name}`}
                  fill
                  sizes="(max-width: 768px) 96px, 160px"
                  className="object-cover z-10"
                  priority={true}
                  unoptimized
                  onError={handleBandImageError}
                />
                <div className="absolute inset-0 bg-black/0 hover:bg-black/20 transition-colors duration-300 z-20 flex items-center justify-center opacity-0 hover:opacity-100">
                  <span className="text-white text-2xl sm:text-3xl">🔍</span>
                </div>
              </>
            )}
          </div>

          <div className="flex-1 space-y-2 sm:space-y-3 w-full">
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <h2 className="font-metal text-xl sm:text-3xl text-metal-rust break-words">
                {band.name}
              </h2>
              <span className={`px-2 sm:px-3 py-1 rounded-full text-xs font-bold bg-metal-gray/50 border border-metal-gray flex items-center gap-1 ${statusConfig.color}`}>
                <span>{statusConfig.icon}</span>
                {statusConfig.label}
              </span>
            </div>

            <div className="flex flex-wrap gap-2 sm:gap-3 text-xs sm:text-sm">
              <span className="flex items-center gap-1 text-gray-300">
                🎸 {band.genre}
              </span>
              <span
                className="flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold border"
                style={{
                  backgroundColor: `${pillarMeta.color}20`,
                  borderColor: pillarMeta.color,
                  color: pillarMeta.color
                }}
              >
                <span>{pillarMeta.icon}</span>
                {band.genre_pillar || 'Heavy Metal'}
              </span>
            </div>

            <div className="flex flex-wrap gap-3 sm:gap-4 text-xs sm:text-sm text-gray-300" suppressHydrationWarning>
              <span className="flex items-center gap-1">🌍 {band.country}</span>
              {band.formed && (
                <span className="flex items-center gap-1">📅 Formé en {band.formed}</span>
              )}
              {typeof band.listeners === 'number' && band.listeners > 0 && (
                <span className="flex items-center gap-1">
                  👥 {band.listeners.toLocaleString('fr-FR')} auditeurs
                </span>
              )}
            </div>

            <FavoriteButton band={band} />
          </div>
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════ */}
      {/* ONGLETS                                             */}
      {/* ═══════════════════════════════════════════════════ */}
      <div className="border-b border-metal-gray">
        <nav className="flex gap-4 sm:gap-6 overflow-x-auto">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`pb-3 px-2 text-sm font-semibold whitespace-nowrap transition-colors border-b-2 ${
                activeTab === tab.id
                  ? 'border-metal-fire text-metal-fire'
                  : 'border-transparent text-gray-400 hover:text-gray-200 hover:border-gray-600'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        <div className="lg:col-span-2 min-h-[300px]" suppressHydrationWarning>

          {/* ─── BIOGRAPHIE ─── */}
          {activeTab === 'about' && (
            <div className="metal-card p-4 sm:p-6">
              <h3 className="font-serif text-lg sm:text-xl mb-3 sm:mb-4 text-metal-rust flex items-center gap-2 flex-wrap">
                📜 Biographie
                {band.biography && (
                  <button
                    onClick={handleTranslate}
                    disabled={isTranslating}
                    className="text-xs font-sans font-normal text-gray-300 bg-metal-gray/30 hover:bg-metal-fire/20 hover:text-metal-fire px-2 py-1 rounded border border-metal-gray/50 transition-all flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed"
                    title={`Traduire en ${currentLang === 'fr' ? 'anglais' : 'français'}`}
                  >
                    {isTranslating ? (
                      <>
                        <span className="animate-spin">⏳</span> Traduction...
                      </>
                    ) : (
                      <>
                        <span>🔄</span> Voir en {currentLang === 'fr' ? 'EN' : 'FR'}
                      </>
                    )}
                  </button>
                )}
              </h3>
              <p className="text-gray-300 text-sm sm:text-base leading-relaxed whitespace-pre-line">
                {isTranslating
                  ? 'Chargement de la traduction...'
                  : (translatedBio || band.biography || 'Aucune biographie disponible pour ce groupe pour le moment.')
                }
              </p>
            </div>
          )}

          {/* ─── DISCOGRAPHIE ─── */}
          {activeTab === 'albums' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              {albums.length > 0 ? (
                albums.map((album) => {
                  const hasAlbumImage = isMounted &&
                    !albumImageErrors.has(album.id) &&
                    album.image_url &&
                    typeof album.image_url === 'string' &&
                    album.image_url.trim() !== '';

                  return (
                    <div
                      key={album.id}
                      className="metal-card p-3 sm:p-4 hover:border-metal-fire/50 transition-colors cursor-pointer"
                      onClick={() => setSelectedAlbum(album)}
                    >
                      <div className="flex items-start gap-3">
                        <div
                          className="w-16 h-16 rounded bg-metal-gray flex items-center justify-center text-2xl shrink-0 overflow-hidden relative"
                          suppressHydrationWarning
                        >
                          <span className="absolute inset-0 flex items-center justify-center z-0">💿</span>
                          {hasAlbumImage && (
                            <Image
                              src={album.image_url!}
                              alt={`Pochette de ${album.title}`}
                              fill
                              sizes="64px"
                              className="object-cover z-10"
                              loading="lazy"
                              unoptimized
                              onError={() => handleAlbumImageError(album.id)}
                            />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <h4 className="font-semibold truncate">{album.title}</h4>
                          <p className="text-xs text-metal-fire mt-1 capitalize">
                            {album.release_type || 'Album'}
                          </p>
                          <p className="text-xs text-gray-400 mt-1">
                            {album.year || 'Année inconnue'}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="col-span-full metal-card p-8 sm:p-12 text-center text-gray-500">
                  Aucune discographie enregistrée pour ce groupe.
                </div>
              )}
            </div>
          )}

          {/* ─── MEMBRES ─── */}
          {activeTab === 'members' && (
            <div className="metal-card p-4 sm:p-6">
              {members.length > 0 ? (
                <ul className="space-y-2 sm:space-y-3">
                  {members.map((member) => (
                    <li key={member.id} className="flex items-center justify-between py-2 border-b border-metal-gray last:border-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-gray-200 text-sm sm:text-base">{member.name}</span>
                        {member.is_active && (
                          <span className="text-[10px] px-1.5 py-0.5 bg-green-500/20 text-green-400 rounded border border-green-500/30">
                            Actuel
                          </span>
                        )}
                      </div>
                      <div className="text-right">
                        <span className="text-xs sm:text-sm text-metal-fire block">{member.role || 'Rôle inconnu'}</span>
                        <span className="text-xs text-gray-500">
                          {formatYearsActive(member)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="text-center py-8 sm:py-12 text-gray-500">
                  Aucune information sur les membres disponible.
                </div>
              )}
            </div>
          )}

          {/* ─── AVIS ─── */}
          {activeTab === 'reviews' && (
            <div>
              <ReviewList bandId={band.id} />
            </div>
          )}

          {/* ─── GROUPES SIMILAIRES ─── */}
          {activeTab === 'similar' && (
            <div>
              <GraphClient
                sourceBand={{
                  band_id: band.id,
                  name: band.name,
                  genre: band.genre,
                  country: band.country,
                }}
              />
            </div>
          )}
        </div>

        {/* ─── SIDEBAR ─── */}
        <div className="space-y-4 sm:space-y-6">
          <ConcertsWidget bandId={band.id} bandName={band.name} />

          <div className="metal-card p-4 sm:p-6 border border-metal-gray">
            <h3 className="font-serif text-base sm:text-lg text-gray-200 mb-2 sm:mb-3">💡 Progression</h3>
            <p className="text-xs sm:text-sm text-gray-400">
              Explorer ce groupe vous a fait gagner <span className="text-metal-fire font-bold">+10 XP</span>
              et contribue à votre progression dans le pilier{' '}
              <span className="font-semibold" style={{ color: pillarMeta.color }}>
                {band.genre_pillar}
              </span>.
            </p>
          </div>
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════ */}
      {/* MODALE D'IMAGE DU GROUPE                            */}
      {/* ═══════════════════════════════════════════════════ */}
      {isImageModalOpen && hasValidBandImage && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-6 bg-black/90 backdrop-blur-md !mt-0"
          onClick={() => setIsImageModalOpen(false)}
        >
          <div
            className="relative flex flex-col items-center rounded-xl border-2 overflow-hidden w-fit h-fit"
            style={{
              borderColor: pillarMeta.color,
              boxShadow: `0 0 40px 8px ${pillarMeta.color}80, 0 0 80px 16px ${pillarMeta.color}40`,
              backgroundColor: 'rgba(0, 0, 0, 0.95)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setIsImageModalOpen(false)}
              className="absolute top-2 right-2 z-30 text-white hover:text-metal-fire transition-colors text-2xl sm:text-3xl bg-black/70 hover:bg-black/90 rounded-full w-9 h-9 sm:w-11 sm:h-11 flex items-center justify-center border border-white/20"
              aria-label="Fermer"
            >
              ✕
            </button>
            <div className="p-3 sm:p-4 pt-12 sm:pt-14">
              <Image
                src={band.image_url!}
                alt={`Photo de ${band.name}`}
                width={1920}
                height={1080}
                className="object-contain max-w-[85vw] max-h-[65vh]"
                style={{ width: '85vw', height: '65vh' }}
                priority
                unoptimized
              />
            </div>
            <div
              className="w-full px-4 py-3 sm:px-6 sm:py-4 border-t-2"
              style={{
                backgroundColor: `${pillarMeta.color}15`,
                borderColor: `${pillarMeta.color}60`,
              }}
            >
              <p className="text-white font-metal text-base sm:text-xl text-center truncate">{band.name}</p>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════ */}
      {/* MODALE D'ALBUM : POCHETTE / PAROLES + AUDIO / TRACKLIST */}
      {/* ═══════════════════════════════════════════════════ */}
      {selectedAlbum && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-6 bg-black/90 backdrop-blur-md !mt-0 overflow-y-auto"
          onClick={closeAlbumModal}
        >
          <div
            className="relative flex flex-col lg:flex-row items-stretch rounded-xl border-2 overflow-hidden w-full max-w-5xl my-auto"
            style={{
              borderColor: pillarMeta.color,
              boxShadow: `0 0 40px 8px ${pillarMeta.color}80, 0 0 80px 16px ${pillarMeta.color}40`,
              backgroundColor: 'rgba(0, 0, 0, 0.95)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={closeAlbumModal}
              className="absolute top-2 right-2 z-30 text-white hover:text-metal-fire transition-colors text-2xl sm:text-3xl bg-black/70 hover:bg-black/90 rounded-full w-9 h-9 sm:w-11 sm:h-11 flex items-center justify-center border border-white/20"
              aria-label="Fermer"
            >
              ✕
            </button>

            {/* ═══════════════════════════════════════════════ */}
            {/* PARTIE GAUCHE : POCHETTE OU PAROLES + AUDIO      */}
            {/* ═══════════════════════════════════════════════ */}
            <div className="w-full lg:w-1/2 p-4 sm:p-6 pt-12 sm:pt-14 flex flex-col justify-center bg-black/20 min-h-[400px]">

              {/* Bouton retour à la pochette */}
              {selectedTrack && (
                <button
                  onClick={resetTrackSelection}
                  className="absolute top-14 left-4 z-20 text-xs text-gray-400 hover:text-metal-fire transition-colors bg-black/70 hover:bg-black/90 px-3 py-1.5 rounded-full border border-white/20 flex items-center gap-1"
                >
                  ← Retour à la pochette
                </button>
              )}

              {!selectedTrack ? (
                // 📀 MODE POCHETTE
                selectedAlbum.image_url ? (
                  <Image
                    src={selectedAlbum.image_url}
                    alt={`Pochette de ${selectedAlbum.title}`}
                    width={800}
                    height={800}
                    className="object-contain w-full max-h-[50vh] lg:max-h-[70vh] drop-shadow-2xl mx-auto"
                    priority
                    unoptimized
                  />
                ) : (
                  <div className="flex items-center justify-center text-7xl text-metal-gray">💿</div>
                )
              ) : (
                // 🎤 MODE PAROLES + AUDIO
                <div className="w-full h-full flex flex-col">
                  <div className="mb-3 text-center">
                    <p className="text-metal-fire font-semibold text-sm sm:text-base">
                      🎵 {selectedTrack.title}
                    </p>
                    <p className="text-gray-500 text-xs mt-1">
                      {band.name} • {selectedAlbum.title}
                    </p>
                  </div>

                  {/* Paroles */}
                  {isLoadingLyrics ? (
                    <div className="flex items-center justify-center flex-1 py-8">
                      <span className="animate-spin text-metal-fire mr-2">⏳</span>
                      <span className="text-gray-400 text-sm">Chargement des paroles...</span>
                    </div>
                  ) : lyricsError ? (
                    <div className="flex items-center justify-center flex-1 text-center py-8">
                      <div>
                        <p className="text-4xl mb-3">🎤</p>
                        <p className="text-gray-500 text-sm italic">{lyricsError}</p>
                      </div>
                    </div>
                  ) : lyrics.length > 0 ? (
                    <div className="flex-1 overflow-hidden min-h-[220px]">
                      <SyncedLyricsViewer
                        lyrics={lyrics}
                        audioRef={audioRef}
                        className="h-full"
                      />
                    </div>
                  ) : (
                    <div className="flex items-center justify-center flex-1 py-8">
                      <p className="text-gray-500 text-sm italic">Aucune parole disponible</p>
                    </div>
                  )}

                  {/* 🆕 LECTEUR AUDIO (API PIPED) */}
                  <div className="mt-4">
                    {isSearchingAudio ? (
                      <div className="flex items-center justify-center py-3 text-xs text-gray-400">
                        <span className="animate-spin mr-2">⏳</span>
                        Recherche de l&apos;audio...
                      </div>
                    ) : audioUrl ? (
                      <div className="p-3 bg-metal-gray/20 rounded-lg border border-metal-fire/30 space-y-2">
                        <audio
                          ref={audioRef}
                          src={audioUrl}
                          controls
                          className="w-full h-10 rounded accent-metal-fire"
                          onError={() => {
                            setAudioError('Erreur de lecture du flux audio');
                            setAudioUrl(null);
                          }}
                        >
                          Votre navigateur ne supporte pas l&apos;élément audio.
                        </audio>

                        <div className="flex flex-wrap items-center justify-center gap-2 text-[10px] text-gray-500">
                          {audioInfo?.quality && (
                            <span className="px-2 py-0.5 bg-metal-gray/30 rounded border border-metal-gray/50">
                              🎧 {audioInfo.quality}
                            </span>
                          )}
                          {audioInfo?.codec && (
                            <span className="px-2 py-0.5 bg-metal-gray/30 rounded border border-metal-gray/50">
                              🔊 {audioInfo.codec}
                            </span>
                          )}
                          <span className="px-2 py-0.5 bg-red-900/20 rounded border border-red-500/30 text-red-400">
                            ▶ Source : Piped (YouTube)
                          </span>
                        </div>
                      </div>
                    ) : audioError ? (
                      <div className="p-3 bg-red-900/20 border border-red-500/40 rounded-lg text-red-200 text-xs flex items-start gap-2">
                        <span>⚠️</span>
                        <div className="flex-1">
                          <p>{audioError}</p>
                          <button
                            onClick={() => handleTrackClick(selectedTrack)}
                            className="mt-1 text-metal-fire hover:underline"
                          >
                            🔄 Réessayer
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-center text-xs text-gray-500 italic">
                        Extrait audio non disponible
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* ═══════════════════════════════════════════════ */}
            {/* PARTIE DROITE : INFORMATIONS + TRACKLIST        */}
            {/* ═══════════════════════════════════════════════ */}
            <div
              className="w-full lg:w-1/2 flex flex-col border-t-2 lg:border-t-0 lg:border-l-2"
              style={{ borderColor: `${pillarMeta.color}60` }}
            >
              <div className="p-4 sm:p-6 pt-12 sm:pt-14 lg:pt-10 flex-1 overflow-y-auto max-h-[50vh] lg:max-h-[70vh] scrollbar-thin scrollbar-thumb-metal-gray scrollbar-track-transparent">
                <h3 className="text-white font-metal text-xl sm:text-2xl text-center lg:text-left mb-4">
                  {selectedAlbum.title}
                </h3>

                <div className="flex flex-wrap items-center justify-center lg:justify-start gap-3 text-xs sm:text-sm text-gray-300 mb-6">
                  <span className="px-2 py-1 rounded-full bg-metal-gray/30 border border-metal-gray capitalize">
                    {selectedAlbum.release_type || 'Album'}
                  </span>
                  {selectedAlbum.year && (
                    <span className="text-metal-fire font-semibold">
                      📅 {selectedAlbum.year}
                    </span>
                  )}
                </div>

                {/* Tracklist dynamique avec tri naturel */}
                {isLoadingTracks ? (
                  <div className="flex items-center justify-center py-8">
                    <span className="animate-spin text-metal-fire mr-2">⏳</span>
                    <span className="text-gray-400">Chargement des pistes...</span>
                  </div>
                ) : sortedTracks.length > 0 ? (
                  <div>
                    <h4 className="text-metal-fire font-semibold text-sm uppercase tracking-wider mb-3 border-b border-metal-gray pb-2">
                      Liste des pistes ({sortedTracks.length})
                    </h4>
                    <ul className="space-y-1.5">
                      {sortedTracks.map((track, index) => {
                        const isSelected = selectedTrack?.title === track.title;
                        const isPlaying = isSelected && !!audioUrl && !audioError;

                        return (
                          <li
                            key={track.id || index}
                            onClick={() => handleTrackClick(track)}
                            className={`flex items-center justify-between text-sm p-2 rounded transition-all cursor-pointer group ${
                              isSelected
                                ? 'bg-metal-fire/20 border border-metal-fire/50 text-white'
                                : 'text-gray-300 hover:bg-metal-gray/20 hover:text-white border border-transparent'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span className={`font-mono text-xs w-8 text-right shrink-0 ${
                                isSelected ? 'text-metal-fire font-bold' : 'text-metal-fire'
                              }`}>
                                {isSelected && isSearchingAudio ? (
                                  <span className="animate-spin inline-block">⏳</span>
                                ) : (
                                  track.position || index + 1
                                )}
                              </span>
                              <span className="group-hover:text-white transition-colors truncate">
                                {track.title}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 ml-2">
                              {track.duration && (
                                <span className={`font-mono text-xs ${isSelected ? 'text-white' : 'text-gray-500'}`}>
                                  {track.duration}
                                </span>
                              )}
                              {isPlaying && (
                                <span className="text-metal-fire text-xs animate-pulse">▶️</span>
                              )}
                              {isSelected && !isPlaying && !isSearchingAudio && (
                                <span className="text-metal-fire text-xs">🎤</span>
                              )}
                              {isSelected && audioError && (
                                <span className="text-red-500 text-xs">⚠️</span>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                    <p className="mt-4 text-[10px] text-gray-600 italic text-center lg:text-left">
                      💡 Clique sur une piste pour afficher les paroles et lancer l&apos;audio
                    </p>
                  </div>
                ) : (
                  <p className="text-gray-500 text-sm italic text-center lg:text-left">
                    Aucune tracklist disponible pour cet album.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
