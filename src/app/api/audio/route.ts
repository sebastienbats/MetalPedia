// 🛡️ POLYFILL : Pour la classe Text requise par le parser JIT de youtubei.js dans Node.js
// Cela évite les erreurs "Text is not defined" lors de la génération JIT de classes comme CardView
if (typeof globalThis.Text === 'undefined') {
  (globalThis as any).Text = class Text {
    text: string;
    runs: any[];
    constructor(data: any) {
      this.text = data?.runs?.map((r: any) => r.text).join('') || data?.simpleText || '';
      this.runs = data?.runs || [];
    }
  };
}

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
    // ✅ SPÉCIFICATION 1 : Nettoyage actif des titres
    const cleanArtist = artist.replace(/\s*\([^)]*\)/g, '').trim();
    const cleanTrack = track.replace(/\s*\([^)]*\)/g, '').trim();
    const searchQuery = `${cleanArtist} - ${cleanTrack}`;

    console.log(`[Audio API] 🔍 Recherche pour : "${searchQuery}"`);

    // ✅ SPÉCIFICATION 2 : Compatibilité avec youtubei.js
    const yt = await Innertube.create({
      retrieve_player: true,
      generate_session_locally: true
    });

    // Fonction utilitaire pour extraire les formats audio de manière infaillible
    const getAudioFormats = (info: any) => {
      const allFormats = [
        ...(info.streaming_data?.adaptive_formats || []),
        ...(info.streaming_data?.formats || [])
      ];
      return allFormats.filter((f: any) => {
        const mimeType = (f.mimeType || f.mime_type || '').toLowerCase();
        // On garde uniquement les formats qui contiennent "audio" et PAS "video"
        return mimeType.includes('audio') && !mimeType.includes('video');
      });
    };

    const search = await yt.search(searchQuery, { type: 'video' });

    if (!search.results || search.results.length === 0) {
      console.warn(`[Audio API] ⚠️ Aucun résultat trouvé pour: "${searchQuery}"`);
      return NextResponse.json({ error: 'Piste introuvable sur YouTube' }, { status: 404 });
    }

    let finalVideo = search.results[0];
    let finalVideoId = (finalVideo as any).id;
    let finalVideoTitle = (finalVideo as any).title?.text || (finalVideo as any).title || 'Unknown Title';

    console.log(`[Audio API] ✅ Vidéo trouvée: "${finalVideoTitle}" (${finalVideoId})`);

    // ✅ SPÉCIFICATION 3 : Gestion des warnings (Le filet de sécurité)
    const originalWarn = console.warn;
    const originalError = console.error;
    
    const suppressYouTubeJIT = (...args: any[]) => {
      const msg = typeof args[0] === 'string' ? args[0] : '';
      // Ignore uniquement les warnings de génération JIT de classes inconnues
      if (msg.includes('JIT generated') || msg.includes('not found!')) {
        return; 
      }
      // Si ce n'est pas un warning JIT, on laisse passer le log normalement
      if (args[0] instanceof Error || msg.includes('Error:')) {
        originalError(...args);
      } else {
        originalWarn(...args);
      }
    };

    console.warn = suppressYouTubeJIT;
    console.error = suppressYouTubeJIT;

    let finalAudioFormats: any[] = [];

    try {
      const info = await yt.getInfo(finalVideoId);
      finalAudioFormats = getAudioFormats(info);
    } catch (infoError) {
      console.warn(`[Audio API] ⚠️ Échec de getInfo pour ${finalVideoId}`);
    } finally {
      // On restaure les consoles originales immédiatement après l'appel
      console.warn = originalWarn;
      console.error = originalError;
    }

    // ✅ SPÉCIFICATION 4 : Recherche de secours (Fallback) si le premier résultat n'a pas de formats audio
    if (finalAudioFormats.length === 0) {
      console.warn(`[Audio API] ⚠️ Aucun format audio pour le 1er résultat. Activation du fallback...`);
      
      const fallbackQueries = [
        `${cleanArtist} - ${cleanTrack} official audio`,
        `${cleanArtist} - ${cleanTrack} lyrics`,
        `${cleanTrack} ${cleanArtist}`,
        `${cleanArtist} ${cleanTrack} official`
      ];

      for (const query of fallbackQueries) {
        console.log(`[Audio API] 🔄 Tentative de recherche de secours : "${query}"`);
        try {
          const fallbackSearch = await yt.search(query, { type: 'video' });
          if (fallbackSearch.results && fallbackSearch.results.length > 0) {
            const fallbackVideo = fallbackSearch.results[0];
            const fallbackVideoId = (fallbackVideo as any).id;
            
            // Réappliquer le filtre de suppression de warnings pour le fallback
            console.warn = suppressYouTubeJIT;
            console.error = suppressYouTubeJIT;
            
            try {
              const fallbackInfo = await yt.getInfo(fallbackVideoId);
              const fallbackAudioFormatsTemp = getAudioFormats(fallbackInfo);

              if (fallbackAudioFormatsTemp.length > 0) {
                console.log(`[Audio API] ✅ Succès avec la recherche de secours : "${query}"`);
                finalVideo = fallbackVideo;
                finalVideoId = fallbackVideoId;
                finalVideoTitle = (fallbackVideo as any).title?.text || (fallbackVideo as any).title || 'Unknown Title';
                finalAudioFormats = fallbackAudioFormatsTemp;
                break; // On a trouvé un format audio, on sort de la boucle
              }
            } finally {
              console.warn = originalWarn;
              console.error = originalError;
            }
          }
        } catch (fallbackError) {
          console.warn(`[Audio API] ⚠️ Échec de la recherche de secours : "${query}"`);
        }
      }
    }

    // ✅ SPÉCIFICATION 5 : Diagnostic Avancé en cas d'échec total (après fallback)
    if (finalAudioFormats.length === 0) {
      console.error('==================================================');
      console.error(`[Audio API] ⚠️ DIAGNOSTIC: Aucun format audio pur trouvé après fallback`);
      console.error('==================================================');
      
      return NextResponse.json({ 
        error: 'Aucun format audio disponible pour cette vidéo',
        debug: { videoId: finalVideoId }
      }, { status: 500 });
    }

    // ✅ SPÉCIFICATION 6 : Tri par bitrate (meilleure qualité)
    finalAudioFormats.sort((a: any, b: any) => {
      const bitrateA = a.audio_bitrate || a.audioBitrate || 0;
      const bitrateB = b.audio_bitrate || b.audioBitrate || 0;
      return bitrateB - bitrateA;
    });

    // ✅ SPÉCIFICATION 7 : Typage sécurisé avec cast 'as any'
    const bestFormat = finalAudioFormats[0] as any;

    // Déchiffrement de l'URL si nécessaire (InnerTube gère cela nativement)
    let audioUrl = bestFormat.url;
    if (bestFormat.decipher && typeof bestFormat.decipher === 'function') {
      try {
        audioUrl = bestFormat.decipher(yt.session.player);
      } catch (decipherError) {
        console.warn('[Audio API] ⚠️ Échec du déchiffrement, utilisation de l\'URL brute');
      }
    }

    // ✅ SPÉCIFICATION 8 : Logs de débogage - Codec et confirmation de génération
    console.log(`[Audio API] 🎵 URL audio générée avec succès (Codec: ${bestFormat.mime_type || bestFormat.mimeType || 'unknown'})`);

    return NextResponse.json({
      success: true,
      audioUrl,
      title: finalVideoTitle,
      videoId: finalVideoId,
      quality: `${bestFormat.audio_bitrate || bestFormat.audioBitrate || 'unknown'}bps`,
      codec: (bestFormat.mime_type || bestFormat.mimeType || 'unknown').split(';')[0],
    }, {
      headers: {
        'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=43200',
      },
    });

  } catch (error: any) {
    // ✅ SPÉCIFICATION 9 : Logs de débogage - Message d'erreur exact en cas d'échec global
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
