import { createClient } from '@/lib/supabase'; // ⚠️ Ajuste le chemin si ton client serveur est ailleurs (ex: '@/lib/supabase/server')
import { NextResponse } from 'next/server';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const bandId = parseInt(id, 10);

    if (isNaN(bandId)) {
      return NextResponse.json({ error: 'ID de groupe invalide' }, { status: 400 });
    }

    const supabase = createClient();

    // 1. Récupérer le MBID du groupe actuel
    const { data: currentBand, error: bandError } = await supabase
      .from('bands')
      .select('mbid, name')
      .eq('id', bandId)
      .single();

    if (bandError || !currentBand?.mbid) {
      return NextResponse.json({ error: 'Groupe non trouvé ou MBID manquant' }, { status: 404 });
    }

    // 2. Interroger l'API ListenBrainz pour les artistes similaires via MBID
    const lbResponse = await fetch(`https://api.listenbrainz.org/1/metadata/artist/${currentBand.mbid}/similar`);
    
    if (!lbResponse.ok) {
      console.error(`ListenBrainz API error: ${lbResponse.status}`);
      return NextResponse.json({ error: 'Échec de la récupération des données ListenBrainz' }, { status: 500 });
    }

    const lbData = await lbResponse.json();
    const similarArtists = lbData.payload?.artists || [];

    if (similarArtists.length === 0) {
      return NextResponse.json({ similar: [] });
    }

    // 3. Extraire les MBIDs pour vérifier leur présence dans Supabase
    const similarMbids = similarArtists
      .map((a: any) => a.artist_mbid)
      .filter((mbid: string) => mbid && typeof mbid === 'string');

    let catalogedBandsMap = new Map();
    if (similarMbids.length > 0) {
      const { data: catalogedBands } = await supabase
        .from('bands')
        .select('id, name, mbid, genre, country, image_url')
        .in('mbid', similarMbids);

      if (catalogedBands) {
        catalogedBands.forEach((b: any) => {
          catalogedBandsMap.set(b.mbid, b);
        });
      }
    }

    // 4. Formater la réponse en croisant les données ListenBrainz et Supabase
    const formattedSimilar = similarArtists.map((artist: any, index: number) => {
      const cataloged = catalogedBandsMap.get(artist.artist_mbid);
      
      return {
        name: cataloged ? cataloged.name : artist.artist_name,
        match: Math.round((artist.score || 0) * 100),
        image_url: cataloged ? cataloged.image_url : null,
        url: cataloged ? `/band/${cataloged.id}` : null,
        band_id: cataloged ? cataloged.id : -(index + 1),
        country: cataloged ? cataloged.country : 'Unknown',
        genre: cataloged ? cataloged.genre : undefined,
        is_cataloged: !!cataloged,
      };
    });

    // Trier par score de similarité décroissant
    formattedSimilar.sort((a: any, b: any) => b.match - a.match);

    return NextResponse.json({ similar: formattedSimilar });

  } catch (error) {
    console.error('Erreur dans l\'API des groupes similaires:', error);
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 });
  }
}
