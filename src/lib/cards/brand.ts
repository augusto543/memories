/** Assinatura discreta da marca nos cards (configurável no editor). */
export const BRAND = {
  name: "Memories",
  tagline: "guardado com cuidado",
  url: (() => {
    const raw = process.env.NEXT_PUBLIC_SITE_URL ?? "";
    try {
      const host = new URL(raw).host;
      return host && !/^localhost|^127\.|^\[::1\]/.test(host) ? host.replace(/^www\./, "") : "";
    } catch {
      return "";
    }
  })(),
};
