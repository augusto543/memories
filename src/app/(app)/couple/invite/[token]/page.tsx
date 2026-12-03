import { redirect } from "next/navigation";

// Links de convite antigos (modelo casal) continuam válidos.
export default async function LegacyCoupleInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  redirect(/^[a-f0-9]{64}$/.test(token) ? `/spaces/invite/${token}` : "/spaces");
}
