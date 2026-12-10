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

    console.log(`[Audio API] 🔍 Recherche pour : "${searchQuery}"`);

    // 1. Initialisation d'InnerTube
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

    // 3. Récupération des infos de streaming
    const info = await yt.getInfo(videoId);

    // 4. 🆕 FILTRAGE ROBUSTE
    const adaptiveFormats = info.streaming_data?.adaptive_formats || [];
    const combinedFormats = info.streaming_data?.formats || [];
    const allFormats = [...adaptiveFormats, ...combinedFormats];

    // Log de diagnostic pour voir ce que youtubei.js renvoie vraiment
    if (allFormats.length > 0) {
      console.log(`[Audio API] 📊 Total formats: ${allFormats.length}`);
      console.log(`[Audio API] 📊 Exemple de format:`, JSON.stringify({
        itag: allFormats[0].itag,
        mime_type: allFormats[0].mime_type,
        has_audio: allFormats[0].has_audio,
        has_video: allFormats[0].has_video,
      }));
    }

    // ✅ FILTRE ROBUSTE : un format est audio pur s'il a has_audio === true et has_video !== true
    // (On utilise !== true au lieu de === false car parfois has_video est undefined)
    const audioFormats = allFormats.filter((f: any) => {
      return f.has_audio === true && f.has_video !== true;
    });

    if (audioFormats.length === 0) {
      console.error(`[Audio API] ❌ Aucun format audio pur trouvé pour ${videoId}. Formats disponibles:`, allFormats.map((f: any) => f.mime_type));
      return NextResponse.json({ error: 'Aucun format audio disponible pour cette vidéo' }, { status: 500 });
    }

    // 5. Trier par qualité (bitrate)
    audioFormats.sort((a: any, b: any) => {
      const bitrateA = a.audio_bitrate || a.bitrate || 0;
      const bitrateB = b.audio_bitrate || b.bitrate || 0;
      return bitrateB - bitrateA;
    });
    
    const bestFormat = audioFormats[0] as any;

    // 6. Déchiffrement de l'URL
    let audioUrl = bestFormat.url || bestFormat.signatureCipher;
    if (bestFormat.decipher && typeof bestFormat.decipher === 'function') {
      try {
        audioUrl = bestFormat.decipher(yt.session.player);
      } catch (decipherError) {
        console.warn('[Audio API] ⚠️ Échec du déchiffrement, utilisation de l\'URL brute');
      }
    }

    console.log(`[Audio API] 🎵 Succès ! URL audio générée`);

    return NextResponse.json({
      success: true,
      audioUrl,
      title: videoTitle,
      videoId,
      quality: `${bestFormat.audio_bitrate || bestFormat.bitrate || 'unknown'}bps`,
      codec: bestFormat.mime_type?.split(';')[0] || 'unknown',
    }, {
      headers: {
        'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=43200',
      },
    });

  } catch (error: any) {
    console.error('==================================================');
    console.error('[Audio API] ❌ ERREUR CRITIQUE:');
    console.error('Message:', error.message);
    console.error('Stack:', error.stack);
    console.error('==================================================');

    return NextResponse.json({ 
      error: 'Erreur interne du serveur',
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    }, { status: 500 });
  }
}
