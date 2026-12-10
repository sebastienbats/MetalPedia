import { NextRequest, NextResponse } from 'next/server';
import { Ytdl } from '@distube/ytdl-core';

// Initialisation de l'instance Ytdl (API v5.x)
const yt = new Ytdl();

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const artist = searchParams.get('artist');
  const track = searchParams.get('track');

  if (!artist || !track) {
    return NextResponse.json({ error: 'Artist and track are required' }, { status: 400 });
  }

  try {
    const cleanArtist = artist.replace(/\s*\([^)]*\)/g, '').trim();
    const cleanTrack = track.replace(/\s*\([^)]*\)/g, '').trim();
    const searchQuery = `${cleanArtist} - ${cleanTrack}`;

    console.log(`[Audio API] 🔍 Début de la recherche pour : "${searchQuery}"`);

    // ÉTAPE 1 : Recherche
    let searchResults;
    try {
      searchResults = await yt.search(searchQuery, { type: 'video' });
    } catch (searchError: any) {
      console.error('[Audio API] ❌ Échec de la recherche yt.search:', searchError.message);
      throw new Error(`Échec de la recherche YouTube: ${searchError.message}`);
    }

    if (!searchResults || searchResults.length === 0) {
      console.warn(`[Audio API] ⚠️ Aucun résultat trouvé pour: "${searchQuery}"`);
      return NextResponse.json({ error: 'Piste introuvable sur YouTube (0 résultat)' }, { status: 404 });
    }

    const video = searchResults[0] as any;
    const videoId = video.id;
    const videoTitle = video.title?.text || video.title || 'Unknown Title';

    console.log(`[Audio API] ✅ Vidéo trouvée: "${videoTitle}" (${videoId})`);

    // ÉTAPE 2 : Récupération des infos et formats
    let info;
    try {
      info = await yt.getInfo(`https://www.youtube.com/watch?v=${videoId}`);
    } catch (infoError: any) {
      console.error('[Audio API] ❌ Échec de yt.getInfo:', infoError.message);
      throw new Error(`Échec de l'extraction des infos YouTube: ${infoError.message}`);
    }

    const audioFormats = info.formats.filter((f: any) => f.hasAudio && !f.hasVideo);

    if (audioFormats.length === 0) {
      console.error(`[Audio API] ❌ Aucun format audio pur trouvé pour ${videoId}`);
      return NextResponse.json({ error: 'Aucun format audio disponible pour cette vidéo' }, { status: 500 });
    }

    audioFormats.sort((a: any, b: any) => (b.audioBitrate || 0) - (a.audioBitrate || 0));
    const bestFormat = audioFormats[0];

    console.log(`[Audio API] 🎵 URL audio générée avec succès (Codec: ${bestFormat.mimeType})`);

    return NextResponse.json({
      success: true,
      audioUrl: bestFormat.url,
      title: videoTitle,
      videoId,
      quality: `${bestFormat.audioBitrate || 'unknown'}bps`,
      codec: bestFormat.mimeType?.split(';')[0] || 'unknown',
    }, {
      headers: {
        'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=43200',
      },
    });

  } catch (error: any) {
    // 🚨 TEMPORAIRE : On affiche le message d'erreur réel pour le débogage
    console.error('[Audio API] ❌ Erreur critique globale:', {
      message: error.message,
      stack: error.stack
    });

    return NextResponse.json({ 
      error: 'Erreur interne du serveur',
      details: error.message || String(error) // <-- C'est ceci qui va nous dire ce qui ne va pas
    }, { status: 500 });
  }
}
