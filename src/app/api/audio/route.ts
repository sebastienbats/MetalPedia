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

    // 🛡️ PROTECTION : Intercepter les erreurs de parsing de youtubei.js
    let info;
    try {
      info = await yt.getInfo(videoId);
    } catch (parseError: any) {
      // C'est ici que l'erreur "MenuCustomIconItem" sera interceptée
      console.warn(`[Audio API] Erreur de parsing youtubei.js pour ${videoId} (bug connu de la librairie) :`, parseError.message);
      
      // On renvoie une erreur propre au lieu de faire planter la route (500)
      return NextResponse.json({ 
        error: 'Erreur de parsing YouTube (mise à jour de l\'API en cours). Veuillez réessayer plus tard.',
        details: process.env.NODE_ENV === 'development' ? parseError.message : undefined
      }, { status: 500 });
    }

    const audioFormats = info.streaming_data?.adaptive_formats?.filter(
      (f: any) => f.has_audio && !f.has_video
    ) || [];

    if (audioFormats.length === 0) {
      return NextResponse.json({ error: 'Aucun format audio disponible pour cette vidéo' }, { status: 500 });
    }

    audioFormats.sort((a: any, b: any) => (b.audioBitrate || 0) - (a.audioBitrate || 0));
    const bestFormat = audioFormats[0];

    return NextResponse.json({
      success: true,
      audioUrl: bestFormat.url,
      title: video.title || searchQuery,
      videoId,
      quality: `${bestFormat.audioBitrate || 'unknown'}bps`,
      codec: bestFormat.mimeType?.split(';')[0] || 'unknown',
    }, {
      headers: {
        'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=43200',
      },
    });

  } catch (error: any) {
    console.error('[Audio API] ❌ Erreur critique globale:', error.message);
    return NextResponse.json({ 
      error: 'Erreur interne du serveur',
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    }, { status: 500 });
  }
}
