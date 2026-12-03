import { redirect } from "next/navigation";

// "Nosso espaço" virou o gerenciamento de espaços.
export default function CouplePage() {
  redirect("/spaces");
}
