---
sidebar_label: Installation
title: Installer MetalPedia en local
---

# 🚀 Installation

## 1. Cloner le dépôt

```bash
git clone https://github.com/sebastienbats/MetalPedia.git
cd MetalPedia
```

## 2. Installer les dépendances

```bash
npm install
```

## 3. Configurer les variables d'environnement

Créez un fichier .env.local à la racine :

```bash
NEXT_PUBLIC_SUPABASE_URL=votre_url_supabase
NEXT_PUBLIC_SUPABASE_ANON_KEY=votre_cle_anon
REVALIDATE_SECRET=une_chaine_aleatoire_securisee
```

## 4. Lancer le serveur de développement

```bash
npm run dev
```

Votre application est accessible sur http://localhost:3000

## 5. Documentation Docusaurus (optionnel)

```bash
cd docs
npm install
npm run start
```
