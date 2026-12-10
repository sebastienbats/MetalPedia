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
    // 🧹 NETTOYAGE DES TITRES : Supprime tout ce qui est entre parenthèses et les espaces superflus
    // Ex: "Highway To Hell (Germany)" devient "Highway To Hell"
    // Ex: "Riff Raff (Glasgow)" devient "Riff Raff"
    const cleanArtist = artist.replace(/\s*\([^)]*\)/g, '').trim();
    const cleanTrack = track.replace(/\s*\([^)]*\)/g, '').trim();
    
    const searchQuery = `${cleanArtist} - ${cleanTrack}`;

    // Initialisation d'InnerTube (youtubei.js)
    const yt = await Innertube.create({
      retrieve_player: true,
    });

    // Recherche de la vidéo
    const search = await yt.search(searchQuery, { type: 'video' });

    if (!search.results || search.results.length === 0) {
      return NextResponse.json({ error: 'Piste introuvable sur YouTube' }, { status: 404 });
    }

    const video = search.results[0] as any;
    const videoId = video.id;

    // Récupération des infos de la vidéo (les warnings de parsing comme MenuCustomIconItem sont gérés en interne par la librairie)
    const info = await yt.getInfo(videoId);

    // Filtrer pour ne garder que les formats AUDIO purs (pas de vidéo)
    const audioFormats = info.streaming_data?.adaptive_formats?.filter(
      (f: any) => f.has_audio && !f.has_video
    ) || [];

    if (audioFormats.length === 0) {
      return NextResponse.json({ error: 'Aucun format audio disponible pour cette vidéo' }, { status: 500 });
    }

    // Trier par qualité (bitrate) et prendre le meilleur
    audioFormats.sort((a: any, b: any) => (b.audio_bitrate || 0) - (a.audio_bitrate || 0));
    const bestFormat = audioFormats[0] as any;

    return NextResponse.json({
      success: true,
      audioUrl: bestFormat.url,
      title: video.title || searchQuery,
      videoId,
      quality: `${bestFormat.audio_bitrate || 'unknown'}bps`,
      codec: bestFormat.mime_type?.split(';')[0] || 'unknown',
    }, {
      headers: {
        'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=43200',
      },
    });

  } catch (error: any) {
    console.error('[Audio API] ❌ Erreur critique:', error);
    return NextResponse.json({ 
      error: 'Erreur interne du serveur',
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    }, { status: 500 });
  }
}
