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

    // 4. 🆕 FILTRAGE ROBUSTE avec les VRAIS noms snake_case de youtubei.js
    const adaptiveFormats = info.streaming_data?.adaptive_formats || [];
    const combinedFormats = info.streaming_data?.formats || [];
    const allFormats = [...adaptiveFormats, ...combinedFormats];

    // Log de diagnostic (à retirer une fois que ça marche)
    console.log(`[Audio API] 📊 ${allFormats.length} formats trouvés`);
    if (allFormats.length > 0) {
      console.log(`[Audio API] 📊 Exemple:`, {
        mime_type: allFormats[0].mime_type,
        has_audio: allFormats[0].has_audio,
        has_video: allFormats[0].has_video,
      });
    }

    // ✅ FILTRE CORRECT : utiliser mime_type et has_audio/has_video (snake_case)
    const audioFormats = allFormats.filter((f: any) => {
      const isAudio = f.mime_type?.toLowerCase().includes('audio') || f.has_audio === true;
      const isNotVideo = f.has_video === false || !f.mime_type?.toLowerCase().includes('video');
      return isAudio && isNotVideo;
    });

    if (audioFormats.length === 0) {
      console.error(`[Audio API] ❌ Aucun format audio pur trouvé pour ${videoId}`);
      return NextResponse.json({ error: 'Aucun format audio disponible' }, { status: 500 });
    }

    // 5. Trier par qualité (bitrate) - snake_case
    audioFormats.sort((a: any, b: any) => {
      const bitrateA = a.audio_bitrate || 0;
      const bitrateB = b.audio_bitrate || 0;
      return bitrateB - bitrateA;
    });
    
    const bestFormat = audioFormats[0] as any;

    // 6. Déchiffrement de l'URL
    let audioUrl = bestFormat.url;
    if (bestFormat.decipher) {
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
      // ✅ snake_case pour la qualité et le codec
      quality: `${bestFormat.audio_bitrate || 'unknown'}bps`,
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
