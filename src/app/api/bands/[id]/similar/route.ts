import { createApiClient } from '@/lib/supabase';
import { NextResponse } from 'next/server';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    
    // ✅ CORRECTION : Utilisation de createApiClient au lieu de createClient
    const supabase = createApiClient();

    if (!supabase) {
      return NextResponse.json(
        { error: 'Erreur de configuration Supabase' },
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
    
    const response = await fetch(listenBrainzUrl, {
      next: { revalidate: 86400 } // Cache pendant 24h pour économiser les requêtes
    });

    if (!response.ok) {
      return NextResponse.json({ similar: [] });
    }

    const lbData = await response.json();
    const similarArtists = lbData.artists || [];

    if (similarArtists.length === 0) {
      return NextResponse.json({ similar: [] });
    }

    // 3. Croiser avec la base Supabase pour voir qui est déjà catalogué
    const artistNames = similarArtists.map((a: any) => a.artist_name);
    
    const { data: catalogedBands } = await supabase
      .from('bands')
      .select('id, name, country, genre, image_url')
      .in('name', artistNames);

    // Créer une Map pour un accès rapide O(1) lors du mappage (insensible à la casse)
    const catalogedMap = new Map();
    if (catalogedBands) {
      catalogedBands.forEach((band: any) => {
        catalogedMap.set(band.name.toLowerCase(), band);
      });
    }

    // 4. Construire le résultat final
    const formattedSimilar = similarArtists.map((artist: any) => {
      const normalizedName = artist.artist_name?.toLowerCase();
      const cataloged = normalizedName ? catalogedMap.get(normalizedName) : null;

      return {
        name: artist.artist_name,
        match: Math.round((artist.score || 0) * 100), // Score converti en pourcentage (0-100)
        image_url: cataloged?.image_url || null,
        url: cataloged ? `/band/${cataloged.id}` : null,
        band_id: cataloged?.id || null,
        country: cataloged?.country || null,
        genre: cataloged?.genre || null,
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
