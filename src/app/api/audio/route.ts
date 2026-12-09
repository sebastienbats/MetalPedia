import { NextRequest, NextResponse } from 'next/server';
import * as ytdlImport from '@distube/ytdl-core';

// 🆕 DIAGNOSTIC : Si tu vois ce message dans ton terminal au démarrage ou au premier appel, 
// la route est bien chargée et reconnue par Next.js !
console.log('✅ [Audio API] Route chargée avec succès !');

// ✅ Gestion robuste de l'interopérabilité ESM/CommonJS pour @distube/ytdl-core
const ytdl = (ytdlImport as any).default || ytdlImport;

// Instances Invidious fiables pour la recherche (alternative légère à YouTube Data API)
const INVIDIOUS_INSTANCES = [
  'https://yewtu.be',
  'https://api.invidious.io',
  'https://invidious.fdn.fr',
  'https://inv.nadeko.net',
  'https://yt.artemislena.eu'
];

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const artist = searchParams.get('artist');
  const track = searchParams.get('track');
  const album = searchParams.get('album');

  if (!artist || !track) {
    return NextResponse.json({ error: 'Artist and track are required' }, { status: 400 });
  }

  try {
    // 🆕 NETTOYAGE DES TITRES : Supprime les mentions entre parenthèses et les espaces superflus
    // Ex: "Highway To Hell (Germany)" devient "Highway To Hell"
    // Ex: "Riff Raff (Glasgow)" devient "Riff Raff"
    const cleanArtist = artist.replace(/\s*\([^)]*\)/g, '').trim();
    const cleanTrack = track.replace(/\s*\([^)]*\)/g, '').trim();
    
    // Une requête simple est BEAUCOUP plus efficace sur YouTube/Invidious
    const searchQuery = `${cleanArtist} ${cleanTrack}`;
    
    console.log(`[Audio API] 🔍 Recherche pour : "${searchQuery}"`);
    
    let searchResult: any = null;
    let lastError: any = null;

    // 1. Recherche de la vidéo via les instances Invidious (fallback automatique)
    for (const instance of INVIDIOUS_INSTANCES) {
      try {
        const url = `${instance}/api/v1/search?q=${encodeURIComponent(searchQuery)}&type=video`;
        const res = await fetch(url, { 
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
          next: { revalidate: 3600 } // Cache Next.js 1h
        });
        
        if (res.ok) {
          const data = await res.json();
          if (data && data.length > 0) {
            // Filtrer pour s'assurer que c'est une vidéo valide (plus de 60s pour éviter les shorts)
            const validVideo = data.find((v: any) => v.videoId && (v.lengthSeconds || 0) > 60);
            if (validVideo) {
              searchResult = validVideo;
              break; // Succès, on sort de la boucle
            }
          }
        }
      } catch (err) {
        lastError = err;
        continue; // Échec sur cette instance, on essaie la suivante
      }
    }

    if (!searchResult) {
      console.warn(`[Audio API] ⚠️ Aucune vidéo trouvée pour: "${searchQuery}"`);
      return NextResponse.json({ error: 'Piste introuvable sur YouTube' }, { status: 404 });
    }

    const videoId = searchResult.videoId;
    console.log(`[Audio API] ✅ Vidéo trouvée: ${searchResult.title} (${videoId})`);

    // 2. Extraction des formats audio via @distube/ytdl-core (gère le déchiffrement YouTube automatiquement)
    const info = await ytdl.getInfo(`https://www.youtube.com/watch?v=${videoId}`);
    
    // Filtrer pour obtenir uniquement les formats audio purs (sans flux vidéo pour économiser la bande passante)
    const audioFormats = info.formats.filter((f: any) => f.hasAudio && !f.hasVideo);
    
    if (audioFormats.length === 0) {
      return NextResponse.json({ error: 'Aucun format audio disponible' }, { status: 500 });
    }

    // Trier par qualité (bitrate) et prendre le meilleur
    audioFormats.sort((a: any, b: any) => (b.audioBitrate || 0) - (a.audioBitrate || 0));
    const bestFormat = audioFormats[0];

    // L'URL est déjà déchiffrée et prête à l'emploi par ytdl-core
    const audioUrl = bestFormat.url;

    return NextResponse.json({
      success: true,
      audioUrl,
      title: searchResult.title,
      videoId,
      quality: `${bestFormat.audioBitrate || 'unknown'}kbps`,
      codec: bestFormat.mimeType?.split(';')[0] || 'unknown',
    }, {
      headers: {
        'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=43200',
      },
    });

  } catch (error) {
    console.error('[Audio API] ❌ Erreur critique:', error);
    return NextResponse.json({ 
      error: 'Erreur interne du serveur',
      details: process.env.NODE_ENV === 'development' ? String(error) : undefined
    }, { status: 500 });
  }
}
