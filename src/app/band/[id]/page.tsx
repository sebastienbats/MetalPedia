import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import type { Metadata } from 'next';
import { metalServerApi } from '@/lib/metal-api';
import BandDetailClient from '@/components/bands/BandDetailClient';
import Loader from '@/components/ui/Loader';

// ✅ OPTIMISATION ISR : 
// Indique à Next.js de régénérer cette page au maximum 1 fois toutes les 24 heures (86400 secondes).
// Cela réduit considérablement les coûts de calcul (compute) sur Vercel.
export const revalidate = 86400;

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateStaticParams() {
  // Pré-génère les pages des groupes les plus populaires au moment du build
  const popularBandIds = [1, 42, 123, 456, 789, 1000];
  return popularBandIds.map((id) => ({ id: String(id) }));
}

export default async function BandPage({ params }: Props) {
  const { id } = await params;
  const bandId = parseInt(id, 10);
  
  if (isNaN(bandId) || bandId <= 0) {
    notFound();
  }

  try {
    // Note : Pour une optimisation ISR complète au niveau des données, assure-toi que 
    // les fonctions de `metalServerApi` utilisent bien l'option `{ next: { revalidate: 86400 } }` 
    // dans leurs appels `fetch` internes. Sinon, le cache de la page (ci-dessus) s'applique quand même.
    const [band, albums, members] = await Promise.all([
      metalServerApi.getBand(bandId),
      metalServerApi.getBandAlbums(bandId),
      metalServerApi.getBandMembers(bandId),
    ]);

    if (!band) {
      notFound();
    }

    return (
      <Suspense fallback={<Loader text="Chargement de la fiche groupe..." />}>
        <BandDetailClient 
          band={band} 
          albums={albums}
          members={members}
        />
      </Suspense>
    );
  } catch (error) {
    console.error(`Error fetching band ${bandId}:`, error);
    notFound();
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  try {
    const bandId = parseInt(id, 10);
    
    // Les métadonnées bénéficient également du cache défini par `export const revalidate`
    const band = await metalServerApi.getBand(bandId);
    
    if (!band) {
      return { title: 'Groupe introuvable' };
    }
    
    return {
      title: `${band.name} — Fiche complète`,
      description: `${band.genre} de ${band.country}, formé en ${band.formed}. Biographie, discographie, membres et critiques sur MetalPedia.`,
      openGraph: {
        title: `${band.name} | MetalPedia`,
        description: `${band.genre} — ${band.country}`,
        type: 'article',
        images: band.image_url ? [band.image_url] : [],
      },
      twitter: {
        card: 'summary_large_image',
        title: `${band.name} | MetalPedia`,
        description: `${band.genre} — Formé en ${band.formed}`,
        images: band.image_url ? [band.image_url] : [],
      },
    };
  } catch {
    return { title: 'Groupe introuvable — MetalPedia' };
  }
}
