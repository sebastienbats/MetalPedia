import { createApiClient } from '@/lib/supabase';
import { NextResponse } from 'next/server';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    
    // ✅ CORRECTION : Utiliser createApiClient au lieu de createClient
    const supabase = createApiClient();
    if (!supabase) {
      return NextResponse.json(
        { error: 'Configuration Supabase manquante' },
        { status: 500 }
      );
    }

    // 1. Récupérer le MBID du groupe actuel
    const { data: currentBand, error: bandError } = await supabase
      .from('bands')
      .select('mbid, name')
      .eq('id', parseInt(id, 10))
      .single();

    if (bandError || !currentBand?.mbid) {
      return NextResponse.json({ similar: [] });
    }

    // 2. Appeler l'API ListenBrainz pour les artistes similaires
    const listenBrainzUrl = `https://api.listenbrainz.org/1/metadata/artist/${currentBand.mbid}/similar`;
    
    const response = await fetch(listenBrainzUrl);
    
    if (!response.ok) {
      return NextResponse.json({ similar: [] });
    }

    const lbData = await response.json();
    const similarArtists = lbData.artists || [];

    if (similarArtists.length === 0) {
      return NextResponse.json({ similar: [] });
    }

    // 3. Croiser avec la base Supabase pour voir qui est déjà catalogué
    const similarMbrids = similarArtists
      .map((a: any) => a.artist_mbid)
      .filter(Boolean);

    const { data: catalogedBands } = await supabase
      .from('bands')
      .select('id, name, mbid, genre, country, image_url')
      .in('mbid', similarMbrids);

    // ✅ CORRECTION : Utiliser const au lieu de let pour éviter le warning ESLint
    const catalogedMap = new Map();
    if (catalogedBands) {
      catalogedBands.forEach((b: any) => {
        if (b.mbid) {
          catalogedMap.set(b.mbid, b);
        }
      });
    }

    // 4. Formater la réponse
    const formattedSimilar = similarArtists.map((artist: any) => {
      const cataloged = catalogedMap.get(artist.artist_mbid);
      
      return {
        name: artist.artist_name,
        match: Math.round((artist.score || 0) * 100),
        image_url: cataloged ? cataloged.image_url : null,
        url: cataloged ? `/band/${cataloged.id}` : null,
        band_id: cataloged ? cataloged.id : null,
        country: cataloged ? cataloged.country : 'Unknown',
        genre: cataloged ? cataloged.genre : undefined,
        is_cataloged: !!cataloged,
      };
    });

    return NextResponse.json({ similar: formattedSimilar });

  } catch (error) {
    console.error('Erreur dans l\'API similar bands:', error);
    return NextResponse.json(
      { similar: [], error: 'Erreur interne du serveur' },
      { status: 500 }
    );
  }
}
