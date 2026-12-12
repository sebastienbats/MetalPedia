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
    // Supprime les mentions entre parenthèses (ex: "Highway To Hell (Germany)" → "Highway To Hell")
    const cleanArtist = artist.replace(/\s*\([^)]*\)/g, '').trim();
    const cleanTrack = track.replace(/\s*\([^)]*\)/g, '').trim();
    const searchQuery = `${cleanArtist} - ${cleanTrack}`;

    // ✅ SPÉCIFICATION 5 : Logs de débogage - Requête exacte envoyée
    console.log(`[Audio API] 🔍 Recherche pour : "${searchQuery}"`);

    // ✅ SPÉCIFICATION 2 : Compatibilité avec youtubei.js
    // Initialisation d'InnerTube avec generate_session_locally pour éviter les bugs de parsing
    // liés aux étagères de billets (TicketShelf / MenuCustomIconItem)
    const yt = await Innertube.create({
      retrieve_player: true,
      generate_session_locally: true
    });

    // Recherche de la vidéo
    const search = await yt.search(searchQuery, { type: 'video' });

    if (!search.results || search.results.length === 0) {
      console.warn(`[Audio API] ⚠️ Aucun résultat trouvé pour: "${searchQuery}"`);
      return NextResponse.json({ error: 'Piste introuvable sur YouTube' }, { status: 404 });
    }

    const video = search.results[0] as any;
    const videoId = video.id;
    const videoTitle = video.title?.text || video.title || 'Unknown Title';

    // ✅ SPÉCIFICATION 5 : Logs de débogage - ID et titre de la vidéo trouvée
    console.log(`[Audio API] ✅ Vidéo trouvée: "${videoTitle}" (${videoId})`);

    // ✅ SPÉCIFICATION 3 : Gestion des warnings (Le filet de sécurité)
    // On intercepte console.warn et console.error pour masquer les avertissements de parsing JIT de youtubei.js
    const originalWarn = console.warn;
    const originalError = console.error;
    
    const suppressYouTubeJIT = (...args: any[]) => {
      const msg = typeof args[0] === 'string' ? args[0] : '';
      // Ignore uniquement les warnings de génération JIT de classes inconnues (ex: CardView, MenuCustomIconItem)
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

    let info: any;
    try {
      info = await yt.getInfo(videoId);
    } finally {
      // On restaure les consoles originales immédiatement après l'appel
      console.warn = originalWarn;
      console.error = originalError;
    }

    // ✅ SPÉCIFICATION 6 : Fonctionnalités intactes - Filtrage audio ultra-robuste basé sur le mimeType
    const audioFormats = info.streaming_data?.adaptive_formats?.filter((f: any) => {
      const mimeType = (f.mimeType || f.mime_type || '').toLowerCase();
      // On garde uniquement les formats qui contiennent "audio/" et PAS "video"
      return mimeType.includes('audio/') && !mimeType.includes('video');
    }) || [];

    if (audioFormats.length === 0) {
      console.warn(`[Audio API] ⚠️ Aucun format audio pur trouvé pour ${videoId}`);
      return NextResponse.json({ error: 'Aucun format audio disponible pour cette vidéo' }, { status: 500 });
    }

    // ✅ SPÉCIFICATION 6 : Fonctionnalités intactes - Tri par bitrate (meilleure qualité)
    audioFormats.sort((a: any, b: any) => {
      const bitrateA = a.audio_bitrate || a.audioBitrate || 0;
      const bitrateB = b.audio_bitrate || b.audioBitrate || 0;
      return bitrateB - bitrateA;
    });

    // ✅ SPÉCIFICATION 4 : Typage sécurisé avec cast 'as any'
    // Cela évite les erreurs TypeScript sur les propriétés audio_bitrate et mime_type
    const bestFormat = audioFormats[0] as any;

    // Déchiffrement de l'URL si nécessaire (InnerTube gère cela nativement)
    let audioUrl = bestFormat.url;
    if (bestFormat.decipher && typeof bestFormat.decipher === 'function') {
      try {
        audioUrl = bestFormat.decipher(yt.session.player);
      } catch (decipherError) {
        console.warn('[Audio API] ⚠️ Échec du déchiffrement, utilisation de l\'URL brute');
      }
    }

    // ✅ SPÉCIFICATION 5 : Logs de débogage - Codec et confirmation de génération
    console.log(`[Audio API] 🎵 URL audio générée avec succès (Codec: ${bestFormat.mime_type || bestFormat.mimeType || 'unknown'})`);

    return NextResponse.json({
      success: true,
      audioUrl,
      title: videoTitle,
      videoId,
      quality: `${bestFormat.audio_bitrate || bestFormat.audioBitrate || 'unknown'}bps`,
      codec: (bestFormat.mime_type || bestFormat.mimeType || 'unknown').split(';')[0],
    }, {
      headers: {
        'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=43200',
      },
    });

  } catch (error: any) {
    // ✅ SPÉCIFICATION 5 : Logs de débogage - Message d'erreur exact en cas d'échec global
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
