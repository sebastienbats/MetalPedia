// 🎯 Détection automatique du préfixe de langue/version injecté par Read the Docs
const rtdLanguage = process.env.READTHEDOCS_LANGUAGE || "fr";
const rtdVersion = process.env.READTHEDOCS_VERSION || "latest";

module.exports = {
  title: "MetalPedia",
  tagline: "Documentation",
  url: "https://metalpedia.readthedocs.io",
  baseUrl: `/${rtdLanguage}/${rtdVersion}/`,

  onBrokenLinks: "warn",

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

  // ✅ Configuration du plugin TypeDoc (corrigée pour v1.4+)
  plugins: [
    [
      "docusaurus-plugin-typedoc",
      {
        // Fichier cible UNIQUE (ne scanne PAS tout src/)
        entryPoints: ["../src/lib/metal-api.ts"],
        tsconfig: "../tsconfig.json",
        
        // Dossier de sortie
        out: "docs/api",
        
        // ✅ NOUVEAU : Ignore les erreurs TypeScript du projet Next.js
        // (car les dépendances next, react, etc. ne sont pas dans docs/node_modules)
        skipErrorChecking: true,
        
        // ✅ NOUVEAU : Ne suit pas les imports externes
        excludeExternals: true,
        
        // ✅ NOUVEAU : Génère une page d'index pour la catégorie
        entryDocument: "index.md",
        
        // ✅ NOUVEAU : Options de nettoyage
        excludePrivate: true,
        excludeProtected: true,
        excludeInternal: true,
        cleanOutputDir: true,
        
        // ✅ NOUVEAU : Thème Markdown pour Docusaurus
        plugin: ["typedoc-plugin-markdown"],
        
        // ✅ NOUVEAU : Options du thème Markdown
        hideBreadcrumbs: false,
        hideInPageTOC: false,
      },
    ],
  ],
};
