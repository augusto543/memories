/**
 * Frases afetivas e contextuais da Home. Determinísticas por dia (não mudam a
 * cada recarregamento) e sempre baseadas em fatos reais do espaço.
 */

export interface PhraseContext {
  today: string;            // YYYY-MM-DD no fuso do app
  hour: number;             // 0-23 no fuso do app
  shared: boolean;          // espaço com mais de uma pessoa
  anniversaryToday: boolean;
  anniversaryYears: number;
  monthiversaryToday: boolean;
  birthdayNames: string[];  // aniversariantes de hoje
  capsulesReady: number;    // cápsulas disponíveis para abrir
  memoriesCount: number;
  daysSinceLastMemory: number | null;
}

function pick<T>(list: T[], seed: string): T {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return list[Math.abs(h) % list.length];
}

export function greeting(hour: number): string {
  if (hour < 5) return "Boa noite";
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

export function contextualPhrase(c: PhraseContext): string {
  if (c.anniversaryToday) {
    return c.anniversaryYears === 1
      ? "Hoje faz um ano. Que bom ter tudo isso guardado."
      : `Hoje completam ${c.anniversaryYears} anos de história.`;
  }
  if (c.birthdayNames.length) {
    return `Hoje é aniversário de ${c.birthdayNames.join(" e ")}. Um bom dia para uma nova memória.`;
  }
  if (c.capsulesReady > 0) {
    return c.capsulesReady === 1
      ? "Uma cápsula do tempo está esperando para ser aberta."
      : `${c.capsulesReady} cápsulas do tempo estão esperando para serem abertas.`;
  }
  if (c.monthiversaryToday) return "Mais um mês juntos. Pequenas datas também contam.";
  if (c.memoriesCount === 0) {
    return c.shared
      ? "Toda história começa com um primeiro registro. Que tal o de vocês?"
      : "Toda história começa com um primeiro registro.";
  }
  if (c.daysSinceLastMemory !== null && c.daysSinceLastMemory > 30) {
    return c.shared
      ? "Faz um tempinho desde a última memória. O que vocês viveram por esses dias?"
      : "Faz um tempinho desde a última memória. O que você viveu por esses dias?";
  }
  const shared = [
    "O passado guardado, o presente celebrado e o futuro preparado.",
    "Cada lembrança aqui foi escolhida por vocês.",
    "Os dias comuns também viram boas histórias.",
    "Um lugar só de vocês, para o que importa.",
    "Hoje também pode virar memória.",
  ];
  const solo = [
    "O passado guardado, o presente celebrado e o futuro preparado.",
    "Suas lembranças, com o cuidado que elas merecem.",
    "Os dias comuns também viram boas histórias.",
    "Hoje também pode virar memória.",
  ];
  return pick(c.shared ? shared : solo, c.today);
}
