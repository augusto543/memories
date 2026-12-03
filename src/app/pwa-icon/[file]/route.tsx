import { ImageResponse } from "next/og";

/**
 * Ícones do app gerados a partir da identidade atual (coração coral sobre o
 * fundo escuro), sem arquivos binários no repositório.
 *  /pwa-icon/192.png · /pwa-icon/512.png · /pwa-icon/maskable-512.png · /pwa-icon/apple-180.png
 */
const SIZES: Record<string, { size: number; maskable: boolean }> = {
  "192.png": { size: 192, maskable: false },
  "512.png": { size: 512, maskable: false },
  "maskable-512.png": { size: 512, maskable: true },
  "apple-180.png": { size: 180, maskable: true },
};

export const dynamic = "force-static";

export function generateStaticParams() {
  return Object.keys(SIZES).map((file) => ({ file }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const spec = SIZES[file];
  if (!spec) return new Response("Not found", { status: 404 });
  const { size, maskable } = spec;
  // Ícones "maskable" precisam do desenho dentro da zona segura (80% central).
  const heart = Math.round(size * (maskable ? 0.42 : 0.5));
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
          background: "radial-gradient(circle at 30% 20%, #3a1a24 0%, #0a0a0c 70%)",
          borderRadius: maskable ? 0 : Math.round(size * 0.22),
        }}
      >
        <svg width={heart} height={heart} viewBox="0 0 24 24">
          <path
            fill="#f0607a"
            d="M12 21s-6.7-4.35-9.33-8.06C.9 10.42 1.6 6.9 4.4 5.5c2.1-1.05 4.5-.4 5.85 1.35L12 8.9l1.75-2.05C15.1 5.1 17.5 4.45 19.6 5.5c2.8 1.4 3.5 4.92 1.73 7.44C18.7 16.65 12 21 12 21z"
          />
        </svg>
      </div>
    ),
    { width: size, height: size },
  );
}
