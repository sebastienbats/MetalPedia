'use client';

import { useEffect, useRef, useState } from 'react';

// ═══════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════
export interface LyricLine {
  time: number; // Temps en secondes
  text: string;
}

interface SyncedLyricsViewerProps {
  lyrics: LyricLine[];
  audioRef: React.RefObject<HTMLAudioElement>;
  className?: string;
}

// ═══════════════════════════════════════════════════════════
// UTILITAIRE : Parseur de format LRC standard
// ═════════════════════════════════════════wx════════════════
/**
 * Convertit une chaîne de caractères au format LRC ([mm:ss.xx] Texte) 
 * en un tableau d'objets LyricLine triés par temps.
 */
export function parseLrc(lrcText: string): LyricLine[] {
  if (!lrcText) return [];
  
  const lines = lrcText.split('\n');
  // Regex pour capturer [mm:ss.xx] ou [mm:ss.xxx]
  const regex = /\[(\d{2}):(\d{2})\.(\d{2,3})\](.*)/;
  const lyrics: LyricLine[] = [];

  for (const line of lines) {
    const match = line.match(regex);
    if (match) {
      const minutes = parseInt(match[1], 10);
      const seconds = parseInt(match[2], 10);
      // Pad avec des zéros au cas où ce serait .xx au lieu de .xxx
      const milliseconds = parseInt(match[3].padEnd(3, '0'), 10);
      const time = minutes * 60 + seconds + milliseconds / 1000;
      const text = match[4].trim();
      
      if (text) {
        lyrics.push({ time, text });
      }
    }
  }

  // Trier par ordre chronologique au cas où
  return lyrics.sort((a, b) => a.time - b.time);
}

// ═══════════════════════════════════════════════════════════
// COMPOSANT PRINCIPAL
// ═══════════════════════════════════════════════════════════
export default function SyncedLyricsViewer({ 
  lyrics, 
  audioRef, 
  className = '' 
}: SyncedLyricsViewerProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);

  // 1. Écouter les mises à jour de temps de l'élément audio
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const handleTimeUpdate = () => {
      const currentTime = audio.currentTime;
      
      // Trouver la dernière ligne dont le temps est <= au temps actuel
      let newIndex = 0;
      for (let i = 0; i < lyrics.length; i++) {
        if (lyrics[i].time <= currentTime) {
          newIndex = i;
        } else {
          break; // Les lyrics sont triés, on peut arrêter la boucle
        }
      }

      if (newIndex !== activeIndex) {
        setActiveIndex(newIndex);
      }
    };

    audio.addEventListener('timeupdate', handleTimeUpdate);
    return () => audio.removeEventListener('timeupdate', handleTimeUpdate);
  }, [audioRef, lyrics, activeIndex]);

  // 2. Défilement automatique fluide vers la ligne active
  useEffect(() => {
    if (activeIndex >= 0 && lineRefs.current[activeIndex] && containerRef.current) {
      lineRefs.current[activeIndex]?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [activeIndex]);

  // 3. Permettre de cliquer sur une ligne pour seeker l'audio
  const handleLineClick = (time: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = time;
      // Optionnel : reprendre la lecture si elle était en pause
      if (audioRef.current.paused) {
        audioRef.current.play();
      }
    }
  };

  if (!lyrics || lyrics.length === 0) {
    return (
      <div className={`flex items-center justify-center h-64 text-gray-500 font-serif italic ${className}`}>
        Aucune parole synchronisée disponible pour ce titre.
      </div>
    );
  }

  return (
    <div 
      ref={containerRef}
      className={`relative h-80 overflow-y-auto overflow-x-hidden scrollbar-thin scrollbar-thumb-metal-gray scrollbar-track-transparent ${className}`}
      style={{
        // Masquer la scrollbar tout en gardant le scroll fonctionnel (optionnel, selon ta config Tailwind)
        scrollbarWidth: 'thin',
      }}
    >
      <div className="flex flex-col items-center justify-center min-h-full py-32 space-y-6">
        {lyrics.map((line, index) => {
          const isActive = index === activeIndex;
          
          return (
            <div
              key={`${line.time}-${index}`}
              ref={(el) => { lineRefs.current[index] = el; }}
              onClick={() => handleLineClick(line.time)}
              className={`
                text-center px-4 py-2 rounded-lg transition-all duration-500 ease-out cursor-pointer
                ${isActive 
                  ? 'text-metal-fire text-xl sm:text-2xl font-bold scale-105 drop-shadow-[0_0_8px_rgba(232,168,76,0.5)]' 
                  : 'text-gray-600 text-sm sm:text-base hover:text-gray-400 hover:scale-105'
                }
              `}
            >
              {line.text}
            </div>
          );
        })}
      </div>
    </div>
  );
}
