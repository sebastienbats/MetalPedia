// src/app/api/audio/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { Innertube } from 'youtubei.js';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const artist = searchParams.get('artist');
  const track = searchParams.get('track');

  if (!artist || !track) {
    return NextResponse.json({ error: 'Artiste et titre requis' }, { status: 400 });
  }

  try {
    // Initialisation d'InnerTube (équivalent JS du package Python innertube)
    const yt = await Innertube.create({ lang: 'fr' });
    
    // Recherche de la piste avec "audio" pour maximiser les chances d'avoir un flux audio
    const search = await yt.search(`${artist} - ${track} audio`, { type: 'video' });
    
    if (search.results && search.results.length > 0) {
      const video = search.results[0] as any;
      
      // Récupération des informations de streaming
      const info = await yt.getInfo(video.id);
      
      // On cherche un format audio (opus ou mp4a)
      const audioFormat = info.chooseFormat({ quality: 'best', type: 'audio' });
      
      if (audioFormat && audioFormat.decipher) {
        // Décryptage de l'URL (nécessaire pour YouTube)
        const audioUrl = audioFormat.decipher(yt.session.player);
        
        return NextResponse.json({ 
          success: true,
          audioUrl: audioUrl,
          title: video.title,
          videoId: video.id
        });
      }
    }
    
    return NextResponse.json({ error: 'Piste audio non trouvée sur YouTube' }, { status: 404 });
  } catch (error) {
    console.error('Erreur API Audio (InnerTube):', error);
    return NextResponse.json({ error: 'Erreur interne du serveur lors de la récupération de l\'audio' }, { status: 500 });
  }
}
