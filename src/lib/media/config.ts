/**
 * Parâmetros de mídia centralizados. Ajuste aqui (e, para limites por plano,
 * na tabela public.plans) — os componentes não guardam números próprios.
 * Os tamanhos são METAS, não garantias: variam com o conteúdo da imagem.
 */
export const MEDIA_CONFIG = {
  photo: {
    /** Maior lado da foto principal. */
    maxDimension: 1920,
    /** Qualidade inicial e mínima aceitável (WebP/JPEG). */
    quality: 0.85,
    minQuality: 0.68,
    /** Faixa desejada; acima disso reduzimos qualidade e, se preciso, resolução. */
    targetMinBytes: 200 * 1024,
    targetMaxBytes: 600 * 1024,
    /** Nunca reduzir abaixo disto ao tentar caber na meta. */
    minDimension: 1280,
    /** Formatos de saída preferidos (o navegador decide o que consegue gerar). */
    preferredType: "image/webp",
  },
  thumb: {
    maxDimension: 400,
    quality: 0.7,
    minQuality: 0.55,
    targetMaxBytes: 50 * 1024,
  },
  input: {
    /** Arquivo escolhido pelo usuário, antes de otimizar. */
    maxBytes: 40 * 1024 * 1024,
    /** Proteção contra imagens gigantes (bombas de descompressão). */
    maxPixels: 60_000_000,
    maxSide: 16_000,
    /** Formatos aceitos na entrada (HEIC/HEIF quando o navegador decodifica). */
    acceptedImageTypes: ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/avif", "image/gif"],
  },
  /** Fotos processadas ao mesmo tempo (decodificar consome muita memória no iOS). */
  processingConcurrency: 1,
  /** Envios simultâneos ao Storage. */
  uploadConcurrency: 2,
  /** Tempo máximo por operação de imagem (Safari pode nunca responder). */
  operationTimeoutMs: 15_000,
  video: {
    maxHeight: 720,
    maxFps: 30,
    targetVideoKbps: 1800,
    targetAudioKbps: 96,
    maxSeconds: 300,
    posterMaxDimension: 640,
    /** Acima disto o envio é retomável (TUS); abaixo, envio simples. */
    resumableAboveBytes: 6 * 1024 * 1024,
  },
  audio: {
    /** Gravação de voz: Opus (WebM/Ogg) ou AAC (Safari) a ~64 kbps. */
    recordBitsPerSecond: 64_000,
    maxSeconds: 600,
  },
  urls: {
    /** Fotos de memórias: suficiente para uma visita longa à página. */
    photoTtlSeconds: 60 * 60,
    /** Cápsulas: curto, porque o acesso depende do horário de abertura. */
    capsuleTtlSeconds: 5 * 60,
  },
} as const;

export const PHOTO_ACCEPT = MEDIA_CONFIG.input.acceptedImageTypes.join(",") + ",.heic,.heif";
