import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import type { Metadata } from 'next';
import { metalServerApi } from '@/lib/metal-api';
import BandDetailClient from '@/components/bands/BandDetailClient';
import Loader from '@/components/ui/Loader';

// ✅ OPTIMISATION ISR : 
// Fallback de 24h (86400 secondes). 
// La page sera revalidée automatiquement après 24h, OU instantanément via revalidateTag('band' ou 'band-{id}').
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
    // ✅ OPTIMISATION ISR : Ajout des tags pour la revalidation à la demande
    // Si tu mets à jour ce groupe via un webhook ou une action serveur, 
    // appelle revalidateTag('band') et revalidateTag(`band-${bandId}`) pour invalider ce cache spécifiquement.
    const revalidateOptions = { next: { tags: ['band', `band-${bandId}`] } };

    const [band, albums, members] = await Promise.all([
      metalServerApi.getBand(bandId, revalidateOptions),
      metalServerApi.getBandAlbums(bandId, revalidateOptions),
      metalServerApi.getBandMembers(bandId, revalidateOptions),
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
    
    // ✅ OPTIMISATION ISR : Le tag est également appliqué ici pour que les métadonnées soient revalidées en même temps
    const band = await metalServerApi.getBand(bandId, { next: { tags: ['band', `band-${bandId}`] } });
    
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
