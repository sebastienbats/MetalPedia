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
    // Nettoyage des titres pour éviter les caractères parasites
    const cleanArtist = artist.replace(/\s*\([^)]*\)/g, '').trim();
    const cleanTrack = track.replace(/\s*\([^)]*\)/g, '').trim();
    
    // Requête de recherche optimisée pour YouTube
    const searchQuery = `${cleanArtist} - ${cleanTrack}`;
    console.log(`[Audio API] 🔍 Recherche native YouTube pour : "${searchQuery}"`);

    // 1. Utiliser la recherche native de @distube/ytdl-core (beaucoup plus fiable qu'Invidious)
    const searchResults = await yt.search(searchQuery, { type: 'video' });

    if (!searchResults || searchResults.length === 0) {
      console.warn(`[Audio API] ⚠️ Aucun résultat trouvé pour: "${searchQuery}"`);
      return NextResponse.json({ error: 'Piste introuvable sur YouTube' }, { status: 404 });
    }

    // Prendre le premier résultat (généralement le plus pertinent/populaire)
    const video = searchResults[0];
    const videoId = video.id;
    // Gestion sécurisée du titre (parfois c'est une string, parfois un objet { text: '...' })
    const videoTitle = typeof video.title === 'string' ? video.title : (video.title?.text || 'Unknown Title');

    console.log(`[Audio API] ✅ Vidéo trouvée: "${videoTitle}" (${videoId})`);

    // 2. Récupérer les informations de streaming (inclut le déchiffrement automatique)
    const info = await yt.getInfo(`https://www.youtube.com/watch?v=${videoId}`);

    // 3. Filtrer pour ne garder que les formats AUDIO purs (pas de vidéo pour économiser la bande passante)
    const audioFormats = info.formats.filter((f: any) => f.hasAudio && !f.hasVideo);

    if (audioFormats.length === 0) {
      return NextResponse.json({ error: 'Aucun format audio disponible pour cette vidéo' }, { status: 500 });
    }

    // 4. Trier par qualité (bitrate) et prendre le meilleur
    audioFormats.sort((a: any, b: any) => (b.audioBitrate || 0) - (a.audioBitrate || 0));
    const bestFormat = audioFormats[0];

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

  } catch (error) {
    console.error('[Audio API] ❌ Erreur critique:', error);
    return NextResponse.json({ 
      error: 'Erreur interne du serveur',
      details: process.env.NODE_ENV === 'development' ? String(error) : undefined
    }, { status: 500 });
  }
}
