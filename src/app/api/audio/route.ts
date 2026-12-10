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
    // Initialisation d'InnerTube avec generate_session_locally pour éviter les bugs de parsing
    const yt = await Innertube.create({
      retrieve_player: true,
      generate_session_locally: true
    });

    const searchQuery = `${artist} - ${track}`;

    const search = await yt.search(searchQuery, { type: 'video' });

    if (!search.results || search.results.length === 0) {
      return NextResponse.json({ error: 'Piste introuvable on YouTube' }, { status: 404 });
    }

    const video = search.results[0] as any;
    const videoId = video.id;
    const videoTitle = video.title?.text || video.title || 'Unknown Title';

    const info = await yt.getInfo(videoId);

    // Filtrer pour ne garder que les formats AUDIO purs
    const audioFormats = info.streaming_data?.adaptive_formats?.filter(
      (f: any) => f.has_audio && !f.has_video
    ) || [];

    if (audioFormats.length === 0) {
      return NextResponse.json({ error: 'Aucun format audio disponible pour cette vidéo' }, { status: 500 });
    }

    // Trier par qualité (bitrate) et prendre le meilleur
    audioFormats.sort((a: any, b: any) => (b.audio_bitrate || 0) - (a.audio_bitrate || 0));
    const bestFormat = audioFormats[0];

    const audioUrl = bestFormat.url;

    console.log(`[Audio API] 🎵 URL audio générée avec succès (Codec: ${bestFormat.mime_type || 'unknown'})`);

    return NextResponse.json({
      success: true,
      audioUrl,
      title: videoTitle,
      videoId,
      // ✅ Utilisation exclusive de snake_case pour correspondre aux types de youtubei.js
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
