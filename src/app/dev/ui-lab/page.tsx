import { notFound } from "next/navigation";
import { UiLab } from "./ui-lab";

/**
 * Laboratório de layout — SOMENTE em desenvolvimento (404 em produção e
 * bloqueado pelo middleware fora de dev). Renderiza componentes reais com
 * conteúdos extremos fictícios para os testes de responsividade
 * (tests/e2e/responsive.spec.ts). Nada aqui lê ou grava dados reais.
 */
export default function UiLabPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <UiLab />;
}
