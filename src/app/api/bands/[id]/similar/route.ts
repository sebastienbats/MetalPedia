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
      return NextResponse.json({ similar: [] });
    }

    const supabase = createApiClient();
    if (!supabase) {
      console.error('[Similar] Supabase client non disponible');
      return NextResponse.json({ similar: [] });
    }

    // 1. Récupérer le MBID du groupe actuel
    const { data: currentBand, error: bandError } = await supabase
      .from('bands')
      .select('mbid, name')
      .eq('id', bandId)
      .single();

    if (bandError || !currentBand?.mbid) {
      console.warn(`[Similar] Groupe ${bandId} non trouvé ou MBID manquant`);
      return NextResponse.json({ similar: [] });
    }

    console.log(`[Similar] Recherche pour "${currentBand.name}" (MBID: ${currentBand.mbid})`);

    // 2. ✅ CORRECTION : Appel à l'API ListenBrainz avec le bon endpoint
    const listenBrainzUrl = `https://api.listenbrainz.org/1/metadata/artist/${currentBand.mbid}?inc=similar-artists`;

    const response = await fetch(listenBrainzUrl, {
      headers: {
        'User-Agent': 'MetalPedia/1.0.0 (contact@metalpedia.dev)',
      },
      next: { revalidate: 86400 }, // Cache 24h
    });

    if (!response.ok) {
      console.warn(`[Similar] ListenBrainz a répondu ${response.status} pour ${currentBand.name}`);
      
      // Si ListenBrainz échoue, on essaie le fallback Last.fm
      return await fallbackToLastFm(currentBand.name, supabase);
    }

    const lbData = await response.json();
    
    // ✅ CORRECTION : Le bon champ est "similar_artists" et non "artists"
    const similarArtists = lbData.similar_artists || [];

    console.log(`[Similar] ListenBrainz a retourné ${similarArtists.length} artistes similaires pour "${currentBand.name}"`);

    if (similarArtists.length === 0) {
      // Pas de résultats ListenBrainz → fallback Last.fm
      return await fallbackToLastFm(currentBand.name, supabase);
    }

    // 3. Extraire les MBIDs des artistes similaires
    const similarMbids = similarArtists
      .map((a: any) => a.artist_mbid)
      .filter((mbid: string) => mbid && typeof mbid === 'string' && mbid.length === 36);

    // 4. Croiser avec Supabase pour trouver les groupes catalogués
    let catalogedBandsMap = new Map<string, any>();

    if (similarMbids.length > 0) {
      const { data: catalogedBands } = await supabase
        .from('bands')
        .select('id, name, mbid, genre, country, image_url')
        .in('mbid', similarMbids);

      if (catalogedBands) {
        catalogedBands.forEach((b: any) => {
          if (b.mbid) {
            catalogedBandsMap.set(b.mbid.toLowerCase(), b);
          }
        });
      }
    }

    // 5. Construire la réponse finale
    const formattedSimilar = similarArtists.map((artist: any) => {
      const mbid = artist.artist_mbid?.toLowerCase();
      const cataloged = mbid ? catalogedBandsMap.get(mbid) : null;

      return {
        name: artist.artist_name || artist.name,
        match: Math.round((artist.score || 0) * 100),
        image_url: cataloged?.image_url || null,
        url: cataloged ? `/band/${cataloged.id}` : null,
        band_id: cataloged?.id || null,
        country: cataloged?.country || 'Unknown',
        genre: cataloged?.genre || undefined,
        is_cataloged: !!cataloged,
      };
    });

    // Trier par score décroissant et limiter à 20
    formattedSimilar.sort((a: any, b: any) => b.match - a.match);

    return NextResponse.json({ similar: formattedSimilar.slice(0, 20) });

  } catch (error) {
    console.error('[Similar] Erreur critique:', error);
    return NextResponse.json({ similar: [] });
  }
}

// ═══════════════════════════════════════════════════════════
// FALLBACK LAST.FM (si ListenBrainz n'a pas de données)
// ═══════════════════════════════════════════════════════════
async function fallbackToLastFm(bandName: string, supabase: any) {
  const lastFmApiKey = process.env.LASTFM_API_KEY;
  
  if (!lastFmApiKey) {
    console.warn('[Similar] Pas de clé Last.fm pour le fallback');
    return NextResponse.json({ similar: [] });
  }

  console.log(`[Similar] Fallback Last.fm pour "${bandName}"`);

  try {
    const lastFmUrl = `https://ws.audioscrobbler.com/2.0/?method=artist.getsimilar&artist=${encodeURIComponent(bandName)}&api_key=${lastFmApiKey}&format=json`;

    const response = await fetch(lastFmUrl, {
      next: { revalidate: 86400 },
    });

    if (!response.ok) {
      console.warn(`[Similar] Last.fm a répondu ${response.status}`);
      return NextResponse.json({ similar: [] });
    }

    const data = await response.json();
    const similarArtists = data?.similarartists?.artist || [];

    if (similarArtists.length === 0) {
      return NextResponse.json({ similar: [] });
    }

    // Chercher ces groupes dans Supabase par nom
    const artistNames = similarArtists.map((a: any) => a.name);

    const { data: catalogedBands } = await supabase
      .from('bands')
      .select('id, name, genre, country, image_url')
      .in('name', artistNames);

    const catalogedMap = new Map<string, any>();
    if (catalogedBands) {
      catalogedBands.forEach((b: any) => {
        catalogedMap.set(b.name.toLowerCase(), b);
      });
    }

    const formattedSimilar = similarArtists.map((artist: any, index: number) => {
      const cataloged = catalogedMap.get(artist.name?.toLowerCase());

      // Récupérer l'image Last.fm si pas d'image Supabase
      let imageUrl = cataloged?.image_url || null;
      if (!imageUrl && artist.image && Array.isArray(artist.image)) {
        const lastImg = artist.image[artist.image.length - 1];
        if (lastImg && lastImg['#text'] && !lastImg['#text'].includes('2a96cbd8b46e442fc41c2b86b821562f')) {
          imageUrl = lastImg['#text'];
        }
      }

      return {
        name: artist.name,
        match: Math.round(parseFloat(artist.match || '0') * 100),
        image_url: imageUrl,
        url: cataloged ? `/band/${cataloged.id}` : null,
        band_id: cataloged ? cataloged.id : null,
        country: cataloged?.country || 'Unknown',
        genre: cataloged?.genre || undefined,
        is_cataloged: !!cataloged,
      };
    });

    formattedSimilar.sort((a: any, b: any) => b.match - a.match);

    console.log(`[Similar] Last.fm fallback: ${formattedSimilar.length} résultats pour "${bandName}"`);

    return NextResponse.json({ similar: formattedSimilar.slice(0, 20) });

  } catch (error) {
    console.error('[Similar] Erreur fallback Last.fm:', error);
    return NextResponse.json({ similar: [] });
  }
}
