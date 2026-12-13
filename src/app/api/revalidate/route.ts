import { revalidateTag } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';

export async function POST(req: NextRequest) {
  // 1. Vérifier le secret pour s'assurer que la requête vient bien de Supabase
  const secret = req.headers.get('x-revalidate-secret');
  
  if (secret !== process.env.REVALIDATE_SECRET) {
    return NextResponse.json({ message: 'Token invalide' }, { status: 401 });
  }

  try {
    // 2. Lire le payload automatique envoyé par Supabase
    const payload = await req.json();
    const { type, table, record, old_record } = payload;

    // 3. Déterminer l'ID du groupe concerné
    // Pour INSERT/UPDATE, l'ID est dans 'record'
    // Pour DELETE, l'ID est dans 'old_record'
    const bandId = record?.id || old_record?.id;

    if (table === 'bands' && bandId) {
      // Invalide le cache spécifique à ce groupe ET le cache général des groupes
      revalidateTag(`band-${bandId}`);
      revalidateTag('bands');
      
      console.log(`✅ Cache revalidé avec succès pour la table '${table}', ID du groupe: ${bandId}`);
      
      return NextResponse.json({ 
        revalidated: true, 
        now: Date.now(),
        message: `Cache invalidé pour le groupe ${bandId}`
      });
    }

    return NextResponse.json({ 
      message: `Table '${table}' ignorée ou ID manquant` 
    }, { status: 200 });

  } catch (error) {
    console.error('❌ Erreur lors de la revalidation:', error);
    return NextResponse.json({ message: 'Erreur lors de la revalidation' }, { status: 500 });
  }
}
