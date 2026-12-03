import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { PHOTOS_BUCKET } from "@/lib/supabase/storage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Entrega uma foto de memória pela mesma origem do app, para que o editor
 * de cards possa desenhá-la no canvas sem "contaminar" a exportação.
 * O acesso passa pelo RLS do usuário (linha em photos + objeto no bucket);
 * nada é público e a resposta só fica no cache privado do navegador.
 * O card exportado é recodificado pelo canvas, então metadados como EXIF/GPS
 * da foto original nunca chegam à imagem final.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return new NextResponse(null, { status: 404 });

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new NextResponse(null, { status: 401 });

  const { data: photo } = await supabase.from("photos")
    .select("storage_path, uploaded_by, share_externally")
    .eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!photo) return new NextResponse(null, { status: 404 });

  const { data: blob, error } = await supabase.storage.from(PHOTOS_BUCKET).download(photo.storage_path);
  if (error || !blob) return new NextResponse(null, { status: 404 });

  return new NextResponse(blob.stream(), {
    headers: {
      "Content-Type": blob.type || "image/jpeg",
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    },
  });
}
