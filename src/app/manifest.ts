import type { MetadataRoute } from "next";

/**
 * Web App Manifest (servido em /manifest.webmanifest). Sem service worker
 * nesta etapa: nada de cache offline de fotos, vídeos ou conteúdo privado.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/home",
    name: "Memories",
    short_name: "Memories",
    description: "Um diário privado para registrar os momentos que importam.",
    lang: "pt-BR",
    start_url: "/home?source=pwa",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0a0a0c",
    theme_color: "#0a0a0c",
    categories: ["lifestyle", "social"],
    icons: [
      { src: "/pwa-icon/192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-icon/512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa-icon/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
