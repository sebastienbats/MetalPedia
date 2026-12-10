import { NextRequest, NextResponse } from 'next/server';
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
    const cleanArtist = artist.replace(/\s*\([^)]*\)/g, '').trim();
    const cleanTrack = track.replace(/\s*\([^)]*\)/g, '').trim();
    const searchQuery = `${cleanArtist} - ${cleanTrack}`;

    console.log(`[Audio API] 🔍 Recherche pour : "${searchQuery}"`);

    // 1. Recherche
    const searchResults = await yt.search(searchQuery, { type: 'video' });

    if (!searchResults || searchResults.length === 0) {
      return NextResponse.json({ error: 'Piste introuvable sur YouTube' }, { status: 404 });
    }

    const video = searchResults[0] as any;
    const videoId = video.id;
    const videoTitle = video.title?.text || video.title || 'Unknown Title';

    console.log(`[Audio API] ✅ Vidéo trouvée: "${videoTitle}" (${videoId})`);

    let audioUrl: string | null = null;
    let codec = 'unknown';
    let quality = 'unknown';

    // ──────────────────────────────────────────────────────
    // MÉTHODE 1 : @distube/ytdl-core (avec headers réalistes)
    // ──────────────────────────────────────────────────────
    try {
      console.log(`[Audio API] 🎵 Tentative d'extraction via ytdl-core...`);
      
      const info = await yt.getInfo(`https://www.youtube.com/watch?v=${videoId}`, {
        requestOptions: {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept-Language': 'fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
          }
        }
      });

      const audioFormats = info.formats.filter((f: any) => f.hasAudio && !f.hasVideo);
      
      if (audioFormats.length > 0) {
        audioFormats.sort((a: any, b: any) => (b.audioBitrate || 0) - (a.audioBitrate || 0));
        const bestFormat = audioFormats[0];
        audioUrl = bestFormat.url;
        codec = bestFormat.mimeType?.split(';')[0] || 'unknown';
        quality = `${bestFormat.audioBitrate || 'unknown'}bps`;
        console.log(`[Audio API] ✅ Succès via ytdl-core !`);
      }
    } catch (ytdlError: any) {
      console.warn(`[Audio API] ⚠️ ytdl-core a échoué (${ytdlError.message}). Activation du fallback...`);
    }

    // ──────────────────────────────────────────────────────
    // MÉTHODE 2 : Fallback sur Piped API (si ytdl-core échoue)
    // ──────────────────────────────────────────────────────
    if (!audioUrl) {
      console.log(`[Audio API] 🔄 Fallback : Récupération via Piped API...`);
      try {
        const pipedRes = await fetch(`https://pipedapi.kavin.rocks/streams/${videoId}`, {
          headers: { 'User-Agent': 'Mozilla/5.0' }
        });
        
        if (pipedRes.ok) {
          const pipedData = await pipedRes.json();
          // Chercher le meilleur flux audio (opus ou m4a)
          const audioStream = pipedData.audioStreams?.find((s: any) => 
            s.codec === 'opus' || s.codec === 'm4a' || s.codec === 'webm'
          );
          
          if (audioStream && audioStream.url) {
            audioUrl = audioStream.url;
            codec = audioStream.codec || 'unknown';
            quality = audioStream.quality || 'unknown';
            console.log(`[Audio API] ✅ Succès via le fallback Piped !`);
          }
        }
      } catch (pipedError) {
        console.error('[Audio API] ❌ Le fallback Piped a également échoué:', pipedError);
      }
    }

    // ──────────────────────────────────────────────────────
    // RÉPONSE FINALE
    // ──────────────────────────────────────────────────────
    if (!audioUrl) {
      return NextResponse.json({ 
        error: 'Impossible d\'extraire l\'audio (YouTube bloque les requêtes serverless)' 
      }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      audioUrl,
      title: videoTitle,
      videoId,
      quality,
      codec,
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
