import { NextRequest, NextResponse } from 'next/server';

// ═══════════════════════════════════════════════════════════
// INSTANCES PIPED (fallback automatique si une instance tombe)
// ═══════════════════════════════════════════════════════════
const PipedInstances = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://api.piped.yt',
  'https://pipedapi.in.projectsegfau.lt',
];

let currentInstanceIndex = 0;

function getPipedInstance(): string {
  return PipedInstances[currentInstanceIndex];
}

function rotateInstance(): void {
  currentInstanceIndex = (currentInstanceIndex + 1) % PipedInstances.length;
  console.log(`[Audio API] 🔄 Basculement vers l'instance Piped: ${getPipedInstance()}`);
}

// ═══════════════════════════════════════════════════════════
// CACHE EN MÉMOIRE (évite les requêtes répétées)
// ═══════════════════════════════════════════════════════════
const audioCache = new Map<string, { url: string; expires: number }>();
const CACHE_TTL = 5 * 60 * 60 * 1000; // 5 heures (les URLs Piped expirent après ~6h)

function getCachedAudio(key: string): string | null {
  const cached = audioCache.get(key);
  if (cached && cached.expires > Date.now()) {
    return cached.url;
  }
  if (cached) {
    audioCache.delete(key);
  }
  return null;
}

function setCachedAudio(key: string, url: string): void {
  audioCache.set(key, { url, expires: Date.now() + CACHE_TTL });
}

// ═══════════════════════════════════════════════════════════
// ENDPOINT PRINCIPAL
// ═══════════════════════════════════════════════════════════
export async function GET(req: NextRequest) {
  const startTime = Date.now();
  const { searchParams } = new URL(req.url);
  const artist = searchParams.get('artist');
  const track = searchParams.get('track');
  const album = searchParams.get('album');

  if (!artist || !track) {
    return NextResponse.json(
      { error: 'Artist and track are required' },
      { status: 400 }
    );
  }

  const cacheKey = `${artist.toLowerCase()}:${track.toLowerCase()}`;
  
  // 1. Vérifier le cache
  const cachedUrl = getCachedAudio(cacheKey);
  if (cachedUrl) {
    console.log(`[Audio API] ✅ Cache hit pour: ${artist} - ${track}`);
    return NextResponse.json({
      success: true,
      audioUrl: cachedUrl,
      cached: true,
    });
  }

  // 2. Construire la requête de recherche
  const searchQuery = `${artist} ${track}${album ? ` ${album}` : ''} official audio`;
  console.log(`[Audio API] 🔍 Recherche Piped: "${searchQuery}"`);

  try {
    // 3. Recherche via Piped
    const instance = getPipedInstance();
    const searchUrl = `${instance}/search?q=${encodeURIComponent(searchQuery)}&filter=music_songs`;
    
    const searchResponse = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'MetalPedia/1.0.0 (contact@metalpedia.dev)',
      },
      next: { revalidate: 86400 }, // Cache Next.js 24h
    });

    if (!searchResponse.ok) {
      console.error(`[Audio API] ❌ Erreur recherche Piped: ${searchResponse.status}`);
      rotateInstance();
      return NextResponse.json(
        { error: 'Service de recherche temporairement indisponible' },
        { status: 503 }
      );
    }

    const searchData = await searchResponse.json();
    const items = searchData.items || [];

    if (items.length === 0) {
      console.log(`[Audio API] ⚠️ Aucun résultat pour: ${searchQuery}`);
      return NextResponse.json(
        { error: 'Piste non trouvée' },
        { status: 404 }
      );
    }

    // 4. Extraire l'ID de la vidéo la plus pertinente
    const video = items[0];
    const videoId = video.url?.replace('/watch?v=', '') || video.videoId;

    if (!videoId) {
      console.error('[Audio API] ❌ ID vidéo invalide');
      return NextResponse.json(
        { error: 'ID vidéo invalide' },
        { status: 500 }
      );
    }

    console.log(`[Audio API] 🎵 Vidéo trouvée: ${video.title} (${videoId})`);

    // 5. Récupérer les streams audio
    const streamsUrl = `${instance}/streams/${videoId}`;
    const streamsResponse = await fetch(streamsUrl, {
      headers: {
        'User-Agent': 'MetalPedia/1.0.0 (contact@metalpedia.dev)',
      },
      next: { revalidate: 21600 }, // Cache 6h
    });

    if (!streamsResponse.ok) {
      console.error(`[Audio API] ❌ Erreur streams Piped: ${streamsResponse.status}`);
      rotateInstance();
      return NextResponse.json(
        { error: 'Impossible de récupérer les flux audio' },
        { status: 503 }
      );
    }

    const streamsData = await streamsResponse.json();
    const audioStreams = streamsData.audioStreams || [];

    if (audioStreams.length === 0) {
      console.error('[Audio API] ❌ Aucun flux audio disponible');
      return NextResponse.json(
        { error: 'Aucun flux audio disponible pour cette vidéo' },
        { status: 500 }
      );
    }

    // 6. Sélectionner le meilleur flux audio (qualité optimale)
    // Priorité : opus > mp4a, et bitrate raisonnable (~128-160kbps)
    const bestStream = audioStreams
      .filter((s: any) => s.url && s.mimeType)
      .sort((a: any, b: any) => {
        // Priorité au codec opus
        const aOpus = a.mimeType?.includes('opus') ? 1 : 0;
        const bOpus = b.mimeType?.includes('opus') ? 1 : 0;
        if (aOpus !== bOpus) return bOpus - aOpus;
        
        // Puis au bitrate (idéalement entre 96000 et 160000)
        const aBitrate = a.bitrate || 0;
        const bBitrate = b.bitrate || 0;
        const aScore = Math.abs(aBitrate - 128000);
        const bScore = Math.abs(bBitrate - 128000);
        return aScore - bScore;
      })[0];

    if (!bestStream || !bestStream.url) {
      console.error('[Audio API] ❌ Impossible de sélectionner un flux audio');
      return NextResponse.json(
        { error: 'Aucun flux audio utilisable' },
        { status: 500 }
      );
    }

    const audioUrl = bestStream.url;
    
    // 7. Mettre en cache
    setCachedAudio(cacheKey, audioUrl);

    const elapsed = Date.now() - startTime;
    console.log(`[Audio API] ✅ Audio récupéré en ${elapsed}ms (qualité: ${bestStream.quality || 'unknown'}, codec: ${bestStream.codec || 'unknown'})`);

    return NextResponse.json({
      success: true,
      audioUrl,
      title: video.title,
      videoId,
      duration: streamsData.duration,
      artist: video.uploaderName || video.uploader,
      quality: bestStream.quality,
      codec: bestStream.codec,
      bitrate: bestStream.bitrate,
      cached: false,
    }, {
      headers: {
        'Cache-Control': 'public, s-maxage=18000, stale-while-revalidate=36000',
      },
    });

  } catch (error) {
    const elapsed = Date.now() - startTime;
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error(`[Audio API] ❌ Erreur critique après ${elapsed}ms:`, errorMessage);
    
    return NextResponse.json(
      { 
        error: 'Erreur interne du serveur',
        details: process.env.NODE_ENV === 'development' ? errorMessage : undefined
      },
      { status: 500 }
    );
  }
}
