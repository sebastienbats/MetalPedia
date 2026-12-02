import { createClient } from '@/lib/supabase/supabase.ts'; // ⚠️ Ajuste le chemin vers ton client Supabase si nécessaire
import { NextResponse } from 'next/server';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const supabase = createClient();

    // 1. Récupérer le MBID du groupe actuel
    const { data: currentBand, error: bandError } = await supabase
      .from('bands')
      .select('mbid, name')
      .eq('id', id)
      .single();

    if (bandError || !currentBand?.mbid) {
      return NextResponse.json(
        { similar: [], error: 'Groupe non trouvé ou MBID manquant' },
        { status: 404 }
      );
    }

    // 2. Interroger l'API ListenBrainz pour les artistes similaires
    const listenBrainzUrl = `https://api.listenbrainz.org/1/metadata/artist/${currentBand.mbid}/similar`;
    const lbResponse = await fetch(listenBrainzUrl, { 
      next: { revalidate: 86400 } // Cache pendant 24h pour économiser les requêtes
    });

    if (!lbResponse.ok) {
      console.warn(`ListenBrainz API a répondu avec le statut: ${lbResponse.status}`);
      return NextResponse.json({ similar: [] });
    }

    const lbData = await lbResponse.json();
    
    // ListenBrainz retourne: { "artists": [ { "artist_mbid": "...", "score": 0.85 }, ... ] }
    const similarMbrids = (lbData.artists || []).map((a: any) => a.artist_mbid);

    if (similarMbrids.length === 0) {
      return NextResponse.json({ similar: [] });
    }

    // 3. Croiser avec la base Supabase pour voir qui est déjà catalogué
    const { data: catalogedSimilar, error: similarError } = await supabase
      .from('bands')
      .select('id, name, mbid, genre, country, image_url')
      .in('mbid', similarMbrids);

    if (similarError) {
      console.error('Erreur Supabase lors de la récupération des groupes similaires:', similarError);
    }

    // 4. Formater la réponse pour correspondre à l'interface attendue par GraphClient
    const formattedSimilar = (catalogedSimilar || []).map((band) => {
      const lbArtist = (lbData.artists || []).find((a: any) => a.artist_mbid === band.mbid);
      
      return {
        name: band.name,
        match: lbArtist ? Math.round(lbArtist.score * 100) : 0, // Score en pourcentage
        image_url: band.image_url,
        url: null, // Ou `/band/${band.id}` si tu veux un lien
        band_id: band.id,
        country: band.country || 'Unknown',
        genre: band.genre,
        is_cataloged: true,
      };
    });

    // Trier par score de similarité décroissant
    formattedSimilar.sort((a, b) => b.match - a.match);

    return NextResponse.json({ similar: formattedSimilar });

  } catch (error) {
    console.error('Erreur critique dans /api/bands/[id]/similar:', error);
    return NextResponse.json(
      { similar: [], error: 'Échec de la récupération des groupes similaires' },
      { status: 500 }
    );
  }
}
