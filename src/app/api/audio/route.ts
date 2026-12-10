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

    // 1. Initialisation d'InnerTube (gère nativement le déchiffrement et contourne les blocages Vercel)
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

    // 3. Récupération des infos de streaming (InnerTube gère le déchiffrement automatiquement)
    const info = await yt.getInfo(videoId);

    // 4. Filtrer pour ne garder que les formats AUDIO purs (pas de vidéo pour économiser la bande passante)
    // Note: youtubei.js utilise snake_case (has_audio, has_video)
    const audioFormats = info.streaming_data?.adaptive_formats?.filter(
      (f: any) => f.has_audio && !f.has_video
    ) || [];

    if (audioFormats.length === 0) {
      return NextResponse.json({ error: 'Aucun format audio disponible' }, { status: 500 });
    }

    // 5. Trier par qualité (bitrate) et prendre le meilleur
    audioFormats.sort((a: any, b: any) => (b.audio_bitrate || 0) - (a.audio_bitrate || 0));
    const bestFormat = audioFormats[0];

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
      // ✅ CORRECTION : Utilisation du snake_case (audio_bitrate, mime_type) conforme aux types de youtubei.js
      quality: `${bestFormat.audio_bitrate || 'unknown'}bps`,
      codec: bestFormat.mime_type?.split(';')[0] || 'unknown',
    }, {
      headers: {
        'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=43200',
      },
    });

  } catch (error: any) {
    console.error('[Audio API] ❌ Erreur critique:', error.message);
    return NextResponse.json({ 
      error: 'Erreur interne du serveur',
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    }, { status: 500 });
  }
}
