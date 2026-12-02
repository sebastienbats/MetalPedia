import { createApiClient } from '@/lib/supabase';
import { NextResponse } from 'next/server';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const bandId = parseInt(id, 10);

    if (isNaN(bandId)) {
      return NextResponse.json({ error: 'ID invalide' }, { status: 400 });
    }

    const supabase = createApiClient();
    
    // ✅ CORRECTION : Vérifier que le client Supabase a bien été initialisé
    if (!supabase) {
      console.error('[Similar Bands] Client Supabase non initialisé (vérifiez les variables d\'environnement)');
      return NextResponse.json({ error: 'Configuration Supabase manquante' }, { status: 500 });
    }

    // 1. Récupérer le MBID du groupe actuel dans Supabase
    const { data: currentBand, error: bandError } = await supabase
      .from('bands')
      .select('mbid, name')
      .eq('id', bandId)
      .single();

    if (bandError || !currentBand?.mbid) {
      console.warn(`[Similar Bands] Groupe ID ${bandId} non trouvé ou sans MBID dans la base de données.`);
      return NextResponse.json({ similar: [] });
    }

    // 2. Interroger l'API ListenBrainz Labs pour les artistes similaires
    const algorithm = 'session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30';
    const listenBrainzUrl = `https://labs.api.listenbrainz.org/similar-artists?artist_mbids=${currentBand.mbid}&algorithm=${algorithm}`;
    const response = await fetch(listenBrainzUrl);

    if (!response.ok) {
      console.error(`[Similar Bands] Erreur ListenBrainz: ${response.status}`);
      return NextResponse.json({ similar: [] });
    }

    const lbData = await response.json();
    // ✅ L'API retourne un tableau. On prend le premier élément pour accéder à similar_artists
    const similarArtists = lbData[0]?.similar_artists || [];

    if (similarArtists.length === 0) {
      console.log(`[Similar Bands] Aucun artiste similaire trouvé pour ${currentBand.name}`);
      return NextResponse.json({ similar: [] });
    }

    // 3. Extraire les MBIDs des artistes similaires pour vérifier s'ils sont dans notre base
    const similarMbids = similarArtists
      .map((a: any) => a.artist_mbid)
      .filter(Boolean);

    if (similarMbids.length === 0) {
      return NextResponse.json({ similar: [] });
    }

    // 4. Vérifier quels artistes sont déjà catalogués dans notre base Supabase
    const { data: catalogedBands, error: catalogError } = await supabase
      .from('bands')
      .select('id, name, mbid, genre, country, image_url')
      .in('mbid', similarMbids);

    if (catalogError) {
      console.error('[Similar Bands] Erreur Supabase:', catalogError);
    }

    // Créer une Map pour un accès rapide O(1)
    const catalogedMap = new Map();
    if (catalogedBands) {
      catalogedBands.forEach((b: any) => {
        if (b.mbid) {
          catalogedMap.set(b.mbid, b);
        }
      });
    }

    // 5. Formater la réponse pour le frontend
    const formattedSimilar = similarArtists.map((artist: any) => {
      const cataloged = catalogedMap.get(artist.artist_mbid);
      return {
        name: artist.name,
        match: artist.score || 0, // Le score ListenBrainz est déjà un entier significatif
        image_url: cataloged ? cataloged.image_url : null,
        url: cataloged ? `/band/${cataloged.id}` : null,
        band_id: cataloged ? cataloged.id : null,
        country: cataloged ? cataloged.country : 'Unknown',
        genre: cataloged ? cataloged.genre : undefined,
        is_cataloged: !!cataloged,
      };
    });

    // Trier par score décroissant et limiter à 20 résultats pour les performances
    formattedSimilar.sort((a: any, b: any) => b.match - a.match);

    return NextResponse.json({ similar: formattedSimilar.slice(0, 20) });

  } catch (error) {
    console.error('[Similar Bands] Erreur critique:', error);
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 });
  }
}
