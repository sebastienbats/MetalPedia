import { createApiClient } from '@/lib/supabase';
import { NextResponse } from 'next/server';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const albumId = parseInt(id, 10);

    if (isNaN(albumId)) {
      return NextResponse.json({ error: 'ID d\'album invalide' }, { status: 400 });
    }

    const supabase = createApiClient();
    
    if (!supabase) {
      console.error('[Tracks API] Client Supabase non initialisé');
      return NextResponse.json({ error: 'Configuration Supabase manquante' }, { status: 500 });
    }

    // Récupérer les tracks de l'album, triées par position puis par ID
    const { data: tracks, error } = await supabase
      .from('tracks')
      .select('id, position, title, duration')
      .eq('album_id', albumId)
      .order('position', { ascending: true, nullsFirst: false })
      .order('id', { ascending: true });

    if (error) {
      console.error('[Tracks API] Erreur Supabase:', error);
      return NextResponse.json({ tracks: [] });
    }

    return NextResponse.json({ tracks: tracks || [] });

  } catch (error) {
    console.error('[Tracks API] Erreur critique:', error);
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 });
  }
}
