import { NextRequest, NextResponse } from 'next/server';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const artist = searchParams.get('artist');
  const track = searchParams.get('track');
  const album = searchParams.get('album');
  const duration = searchParams.get('duration');

  if (!artist || !track) {
    return NextResponse.json({ error: 'Artist and track are required' }, { status: 400 });
  }

  try {
    // Construction de l'URL lrclib avec les paramètres disponibles
    const url = new URL('https://lrclib.net/api/get');
    url.searchParams.append('artist_name', artist);
    url.searchParams.append('track_name', track);
    if (album) url.searchParams.append('album_name', album);
    if (duration) url.searchParams.append('duration', duration);

    const response = await fetch(url.toString(), {
      // Cache les résultats pendant 24h (86400s) pour économiser les requêtes
      next: { revalidate: 86400 } 
    });

    if (!response.ok) {
      if (response.status === 404) {
        return NextResponse.json({ error: 'Lyrics not found' }, { status: 404 });
      }
      throw new Error(`lrclib API error: ${response.status}`);
    }

    const data = await response.json();
    
    // On renvoie les paroles synchronisées (format LRC) ou à défaut les paroles simples
    return NextResponse.json({
      syncedLyrics: data.syncedLyrics || null,
      plainLyrics: data.plainLyrics || null,
    });

  } catch (error) {
    console.error('Erreur lors de la récupération des paroles:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
