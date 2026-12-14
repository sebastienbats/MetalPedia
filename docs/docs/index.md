---
id: index
title: Bienvenue sur MetalPedia
sidebar_label: Accueil
slug: /
---

# 🎸 MetalPedia

**La première encyclopédie collaborative du Metal.**

## 🚀 À propos du projet

MetalPedia est une application web complète construite avec **Next.js 15**, **Supabase**, et **Tailwind CSS**, dédiée à la documentation des groupes de metal, leurs albums, membres, et l'univers qui les entoure.

## 🛠️ Architecture technique

- **Frontend** : Next.js 15 (App Router) avec React 18
- **Backend** : Supabase (PostgreSQL + Auth + Storage)
- **API Audio** : `youtubei.js` pour l'extraction des flux audio
- **Paroles** : Intégration avec LRCLIB
- **Documentation** : Docusaurus 3 + TypeDoc (générée automatiquement)
- **Hébergement** : Vercel (app) + Read the Docs (documentation)
- **PWA** : Service Worker via `next-pwa`

## 📚 Sections de la documentation

| Section | Description |
|---------|-------------|
| [🏠 Accueil](/) | Vue d'ensemble du projet |
| [📖 Guide](/guide/introduction) | Comment installer et contribuer |
| [🔌 API Reference](/api) | Référence auto-générée du code TypeScript |
| [🎨 Design System](/design-system) | Couleurs, typographie, composants |

## ⚡ Démarrage rapide

```bash
# Cloner le dépôt
git clone https://github.com/sebastienbats/MetalPedia.git
cd MetalPedia

# Installer les dépendances de l'app
npm install

# Lancer en développement
npm run dev

# Pour la documentation
cd docs && npm install && npm run start
