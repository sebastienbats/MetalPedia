module.exports = {
  title: "MetalPedia",
  tagline: "Documentation",
  url: "https://metalpedia.readthedocs.io",
  baseUrl: "/en/latest/",
  onBrokenLinks: "warn",
  onBrokenMarkdownLinks: "warn",  // ← clé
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
};   