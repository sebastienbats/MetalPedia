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
    const cleanArtist = artist.replace(/\s*\([^)]*\)/g, '').trim();
    const cleanTrack = track.replace(/\s*\([^)]*\)/g, '').trim();
    const searchQuery = `${cleanArtist} - ${cleanTrack}`;

    const yt = await Innertube.create({
      retrieve_player: true,
    });

    const search = await yt.search(searchQuery, { type: 'video' });

    if (!search.results || search.results.length === 0) {
      return NextResponse.json({ error: 'Piste introuvable sur YouTube' }, { status: 404 });
    }

    const video = search.results[0] as any;
    const videoId = video.id;
    const videoTitle = video.title?.text || video.title || 'Unknown Title';

    const info = await yt.getInfo(videoId);

    const audioFormats = info.streaming_data?.adaptive_formats?.filter(
      (f: any) => f.has_audio && !f.has_video
    ) || [];

    if (audioFormats.length === 0) {
      return NextResponse.json({ error: 'Aucun format audio disponible pour cette vidéo' }, { status: 500 });
    }

    audioFormats.sort((a: any, b: any) => (b.audio_bitrate || b.bitrate || 0) - (a.audio_bitrate || a.bitrate || 0));
    const bestFormat = audioFormats[0] as any;

    return NextResponse.json({
      success: true,
      audioUrl: bestFormat.url,
      title: videoTitle,
      videoId,
      // ✅ Cast en 'any' pour contourner les limitations strictes des types Format de youtubei.js
      quality: `${bestFormat.audio_bitrate || bestFormat.bitrate || 'unknown'}bps`,
      codec: bestFormat.mime_type?.split(';')[0] || bestFormat.mimeType?.split(';')[0] || 'unknown',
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
