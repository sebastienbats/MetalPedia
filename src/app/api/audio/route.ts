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
    // 🛡️ CONTRE-MESURE : generate_session_locally: true empêche YouTube d'envoyer 
    // l'UI spécifique au compte (comme les étagères de billets "TicketShelf" / "MenuCustomIconItem"),
    // ce qui contourne le bug de parsing de youtubei.js et garde les logs propres.
    const yt = await Innertube.create({
      generate_session_locally: true,
      retrieve_player: true,
    });

    const searchQuery = `${artist} - ${track}`;
    console.log(`[Audio API] 🔍 Recherche pour : "${searchQuery}"`);

    const search = await yt.search(searchQuery, { type: 'video' });

    if (!search.results || search.results.length === 0) {
      return NextResponse.json({ error: 'Piste introuvable sur YouTube' }, { status: 404 });
    }

    const video = search.results[0] as any;
    const videoId = video.id;
    const videoTitle = video.title?.text || video.title || 'Unknown Title';

    console.log(`[Audio API] ✅ Vidéo trouvée: "${videoTitle}" (${videoId})`);

    // Récupération des infos de streaming
    const info = await yt.getInfo(videoId);

    // 🛡️ EXTRACTION ROBUSTE : On vérifie à la fois 'formats' et 'adaptive_formats',
    // et on normalise le nom de la propriété (mimeType ou mime_type) pour être compatible 
    // avec toutes les versions de youtubei.js.
    const formats = info.streaming_data?.formats || [];
    const adaptiveFormats = info.streaming_data?.adaptive_formats || [];
    const allFormats = [...formats, ...adaptiveFormats];

    const audioFormats = allFormats.filter((f: any) => {
      const mimeType = (f.mimeType || f.mime_type || '').toLowerCase();
      return mimeType.includes('audio') && !mimeType.includes('video');
    });

    if (audioFormats.length === 0) {
      console.warn(`[Audio API] ⚠️ Aucun format audio pur trouvé pour ${videoId}`);
      return NextResponse.json({ error: 'Format audio non disponible pour cette vidéo' }, { status: 404 });
    }

    // Trier par qualité (bitrate) et prendre le meilleur
    audioFormats.sort((a: any, b: any) => {
      const bitrateA = a.audioBitrate || a.audio_bitrate || 0;
      const bitrateB = b.audioBitrate || b.audio_bitrate || 0;
      return bitrateB - bitrateA;
    });

    const bestFormat = audioFormats[0];
    const audioUrl = bestFormat.url;

    console.log(`[Audio API] 🎵 URL audio générée avec succès (Codec: ${bestFormat.mimeType || bestFormat.mime_type})`);

    return NextResponse.json({
      success: true,
      audioUrl,
      title: videoTitle,
      videoId,
      quality: `${bestFormat.audioBitrate || bestFormat.audio_bitrate || 'unknown'}bps`,
      codec: (bestFormat.mimeType || bestFormat.mime_type || 'unknown').split(';')[0],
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
