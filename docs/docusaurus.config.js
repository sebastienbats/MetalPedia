module.exports = {
  title: "MetalPedia",
  tagline: "Documentation",
  url: "https://metalpedia.readthedocs.io",
  baseUrl: "/fr/latest/", // Note : Read the Docs gère souvent ce préfixe automatiquement. Si tu as des soucis d'images, essaie "/"
  onBrokenLinks: "warn",
  
  // ✅ CORRECTION DU WARNING : Déplacement de onBrokenMarkdownLinks ici
  markdown: {
    hooks: {
      onBrokenMarkdownLinks: "warn",
    },
  },

  presets: [
    [
      "classic",
      {
        docs: {
          path: "docs",
          routeBasePath: "/",
        },
      },
    ],
  ],

  // ✅ CONFIGURATION DU PLUGIN TYPEDOC (Pour la génération automatique de l'API)
  plugins: [
    [
      "docusaurus-plugin-typedoc",
      {
        // Chemin vers ton fichier API (remonte d'un cran avec ../ car le config est dans le dossier docs/)
        entryPoints: ["../src/lib/metal-api.ts"],
        
        // Chemin vers ton tsconfig.json à la racine du projet
        tsconfig: "../tsconfig.json",
        
        // Dossier de sortie où TypeDoc va générer les fichiers Markdown
        out: "docs/api",
        
        // Configuration de la barre latérale (Sidebar)
        sidebar: {
          categoryLabel: "API Reference",
          position: 2,
        },
        
        // Options pour nettoyer et sécuriser la sortie
        excludePrivate: true,
        excludeProtected: true,
        excludeInternal: true,
        cleanOutputDir: true,
      },
    ],
  ],
};
