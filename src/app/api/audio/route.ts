import { NextRequest, NextResponse } from 'next/server';
import { Innertube } from 'youtubei.js';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const artist = searchParams.get('artist');
  const track = searchParams.get('track');

  if (!artist || !track) {
    return NextResponse.json({ error: 'Artist and track are required' }, { status: 400 });
  }

  try {
    // Nettoyage des titres pour une recherche optimale
    const cleanArtist = artist.replace(/\s*\([^)]*\)/g, '').trim();
    const cleanTrack = track.replace(/\s*\([^)]*\)/g, '').trim();
    const searchQuery = `${cleanArtist} - ${cleanTrack}`;

    console.log(`[Audio API] 🔍 Recherche pour : "${searchQuery}"`);

    // 1. Initialisation d'InnerTube
    const yt = await Innertube.create({ 
      lang: 'fr',
      retrieve_player: true 
    });

    // 2. Recherche de la vidéo
    const searchResults = await yt.search(searchQuery, { type: 'video' });

    if (!searchResults || searchResults.results.length === 0) {
      console.warn(`[Audio API] ⚠️ Aucun résultat pour: "${searchQuery}"`);
      return NextResponse.json({ error: 'Piste introuvable sur YouTube' }, { status: 404 });
    }

    const video = searchResults.results[0] as any;
    const videoId = video.id;
    const videoTitle = video.title?.text || video.title || 'Unknown Title';

    console.log(`[Audio API] ✅ Vidéo trouvée: "${videoTitle}" (${videoId})`);

    // 3. Récupération des infos de streaming
    const info = await yt.getInfo(videoId);

    // 4. Filtrer pour ne garder que les formats AUDIO purs
    const audioFormats = info.streaming_data?.adaptive_formats?.filter(
      (f: any) => f.has_audio && !f.has_video
    ) || [];

    if (audioFormats.length === 0) {
      return NextResponse.json({ error: 'Aucun format audio disponible' }, { status: 500 });
    }

    // 5. Trier par qualité (bitrate) en vérifiant les deux orthographes possibles
    audioFormats.sort((a: any, b: any) => {
      const bitrateA = a.audio_bitrate || a.audioBitrate || 0;
      const bitrateB = b.audio_bitrate || b.audioBitrate || 0;
      return bitrateB - bitrateA;
    });
    
    // Cast en 'any' pour éviter les erreurs strictes de TypeScript sur les propriétés de Format
    const bestFormat = audioFormats[0] as any;

    // InnerTube fournit l'URL déjà déchiffrée ou avec la méthode pour le faire
    let audioUrl = bestFormat.url;
    if (bestFormat.decipher) {
      audioUrl = bestFormat.decipher(yt.session.player);
    }

    return NextResponse.json({
      success: true,
      audioUrl,
      title: videoTitle,
      videoId,
      // ✅ VÉRIFICATION DOUBLE : snake_case ET camelCase pour une compatibilité totale
      quality: `${bestFormat.audio_bitrate || bestFormat.audioBitrate || 'unknown'}bps`,
      codec: bestFormat.mime_type?.split(';')[0] || bestFormat.mimeType?.split(';')[0] || 'unknown',
    }, {
      headers: {
        'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=43200',
      },
    });

  } catch (error: any) {
    // 🚨 MODE DÉBOGAGE ACTIVÉ : On logue et on renvoie l'erreur exacte
    const errorMsg = error instanceof Error ? error.message : String(error);
    const errorStack = error instanceof Error ? error.stack : 'No stack trace';
    
    console.error('==================================================');
    console.error('[Audio API] ❌ ERREUR CRITIQUE EXÉCUTION:');
    console.error('Message:', errorMsg);
    console.error('Stack:', errorStack);
    console.error('==================================================');

    return NextResponse.json({ 
      error: 'Erreur interne du serveur',
      // TEMPORAIRE : Cela affichera l'erreur exacte dans ton navigateur pour le débogage
      details: errorMsg 
    }, { status: 500 });
  }
}
