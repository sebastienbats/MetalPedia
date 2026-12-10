import { NextRequest, NextResponse } from 'next/server';
// ✅ NOUVEAU : Import nommé et instanciation de la classe Ytdl (API v5.x)
import { Ytdl } from '@distube/ytdl-core';

const yt = new Ytdl();

// Instances Invidious fiables pour la recherche (évite les rate limits YouTube)
const INVIDIOUS_INSTANCES = [
  'https://yewtu.be',
  'https://api.invidious.io',
  'https://invidious.fdn.fr',
  'https://inv.nadeko.net',
  'https://yt.artemislena.eu'
];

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

    let searchResult: any = null;

    // 1. Recherche via les instances Invidious
    for (const instance of INVIDIOUS_INSTANCES) {
      try {
        const url = `${instance}/api/v1/search?q=${encodeURIComponent(searchQuery)}&type=video`;
        const res = await fetch(url, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
        });

        if (res.ok) {
          const data = await res.json();
          if (data && data.length > 0) {
            // Filtrer pour éviter les YouTube Shorts (< 60 secondes)
            const validVideo = data.find((v: any) => v.videoId && (v.lengthSeconds || 0) > 60);
            if (validVideo) {
              searchResult = validVideo;
              console.log(`[Audio API] ✅ Vidéo trouvée via ${instance}: "${validVideo.title}" (${validVideo.videoId})`);
              break; // Succès, on sort de la boucle
            }
          }
        }
      } catch (err) {
        continue; // Échec sur cette instance, on essaie la suivante
      }
    }

    if (!searchResult) {
      console.warn(`[Audio API] ⚠️ Aucune vidéo trouvée pour: "${searchQuery}"`);
      return NextResponse.json({ error: 'Piste introuvable sur YouTube' }, { status: 404 });
    }

    const videoId = searchResult.videoId;
    console.log(`[Audio API] 🎵 Extraction des formats audio pour: ${videoId}`);

    // 2. Extraction des informations via la NOUVELLE API v5.x
    const info = await yt.getInfo(`https://www.youtube.com/watch?v=${videoId}`);

    // Filtrer pour ne garder que les formats AUDIO purs (pas de vidéo)
    const audioFormats = info.formats.filter((f: any) => f.hasAudio && !f.hasVideo);

    if (audioFormats.length === 0) {
      return NextResponse.json({ error: 'Aucun format audio disponible pour cette vidéo' }, { status: 500 });
    }

    // Trier par qualité (bitrate) et prendre le meilleur
    audioFormats.sort((a: any, b: any) => (b.audioBitrate || 0) - (a.audioBitrate || 0));
    const bestFormat = audioFormats[0];

    // En v5.x, yt.getInfo() déchiffre déjà l'URL, elle est prête à l'emploi
    const audioUrl = bestFormat.url;

    return NextResponse.json({
      success: true,
      audioUrl,
      title: searchResult.title,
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
