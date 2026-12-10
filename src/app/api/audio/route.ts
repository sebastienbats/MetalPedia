import { NextRequest, NextResponse } from 'next/server';
// ✅ Import nommé et instanciation de la classe Ytdl (API v5.x)
import { Ytdl } from '@distube/ytdl-core';

const yt = new Ytdl();

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const artist = searchParams.get('artist');
  const track = searchParams.get('track');

  if (!artist || !track) {
    return NextResponse.json({ error: 'Artist and track are required' }, { status: 400 });
  }

  try {
    // 1. Nettoyage des titres pour une recherche optimale (supprime les mentions entre parenthèses)
    const cleanArtist = artist.replace(/\s*\([^)]*\)/g, '').trim();
    const cleanTrack = track.replace(/\s*\([^)]*\)/g, '').trim();
    const searchQuery = `${cleanArtist} - ${cleanTrack}`;

    console.log(`[Audio API] 🔍 Recherche native YouTube pour : "${searchQuery}"`);

    // 2. Recherche via la méthode native de @distube/ytdl-core
    const searchResults = await yt.search(searchQuery, { type: 'video' });

    if (!searchResults || searchResults.length === 0) {
      console.warn(`[Audio API] ⚠️ Aucun résultat trouvé pour: "${searchQuery}"`);
      return NextResponse.json({ error: 'Piste introuvable sur YouTube' }, { status: 404 });
    }

    // 3. Filtrer pour éviter les YouTube Shorts (< 60 secondes) et prendre le meilleur résultat
    // Fallback sur le premier résultat si aucun ne dépasse 60s (cas de titres très courts ou live)
    const validVideo = searchResults.find((v: any) => v.id && (v.duration || 0) > 60) || searchResults[0];
    
    const videoId = validVideo.id;
    // Gestion sécurisée du titre (parfois c'est une string, parfois un objet { text: '...' })
    const videoTitle = typeof validVideo.title === 'string' 
      ? validVideo.title 
      : (validVideo.title?.text || 'Unknown Title');

    console.log(`[Audio API] ✅ Vidéo trouvée: "${videoTitle}" (${videoId})`);

    // 4. Extraction des informations de streaming (inclut le déchiffrement automatique des URLs)
    const info = await yt.getInfo(`https://www.youtube.com/watch?v=${videoId}`);

    // 5. Filtrer pour ne garder que les formats AUDIO purs (pas de vidéo pour économiser la bande passante)
    const audioFormats = info.formats.filter((f: any) => f.hasAudio && !f.hasVideo);

    if (audioFormats.length === 0) {
      console.error(`[Audio API] ❌ Aucun format audio pur trouvé pour ${videoId}`);
      return NextResponse.json({ error: 'Aucun format audio disponible pour cette vidéo' }, { status: 500 });
    }

    // 6. Trier par qualité (bitrate) et prendre le meilleur
    audioFormats.sort((a: any, b: any) => (b.audioBitrate || 0) - (a.audioBitrate || 0));
    const bestFormat = audioFormats[0];

    // En v5.x, yt.getInfo() gère le déchiffrement nativement, l'URL est prête à l'emploi
    const audioUrl = bestFormat.url;

    return NextResponse.json({
      success: true,
      audioUrl,
      title: videoTitle,
      videoId,
      quality: `${bestFormat.audioBitrate || 'unknown'}bps`,
      codec: bestFormat.mimeType?.split(';')[0] || 'unknown',
    }, {
      headers: {
        'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=43200',
      },
    });

  } catch (error) {
    console.error('[Audio API] ❌ Erreur critique:', error);
    return NextResponse.json({ 
      error: 'Erreur interne du serveur lors de la récupération de l\'audio',
      details: process.env.NODE_ENV === 'development' ? String(error) : undefined
    }, { status: 500 });
  }
}
