# Mobile First — padrão obrigatório

O Memories é usado principalmente no celular. **Toda tela nova ou alterada é
desenhada primeiro para 320–430 px** e só depois ampliada para tablet e
desktop. Este documento é a referência: regras do design system, o que foi
auditado, como testar e o que ainda falta.

---

## 1. Regras obrigatórias

### Texto escrito por pessoas
Notas, descrições, relatos, perspectivas, cartas, comentários, respostas,
sonhos, títulos e nomes podem ter 5.000 caracteres, palavras sem espaço, URLs
enormes e emojis. Nunca deixe isso alargar a página.

| Situação | Use |
|---|---|
| Texto livre (preserva parágrafos e quebra qualquer palavra) | `.text-user` |
| Título, nome, local, etiqueta | `.break-anywhere` (ou `truncate` quando for uma linha só) |
| Listas e cards (resumo) | `<ExpandableText text lines={2…6} />` — mostra "Ler mais" só se o texto passar do limite |
| Tela de detalhe (texto inteiro) | `<ExpandableText text />` sem `lines`, ou `.text-user` |

- **Proibido** esconder estouro com `overflow-x: hidden` global (em `body`,
  `main` ou layout). A causa precisa ser corrigida no componente.
- Filhos de `grid` já têm `min-width: 0` (globals.css). Em `flex`, coloque
  `min-w-0` no item que contém texto.
- `<select>` com opções escritas por pessoas: `min-w-0 max-w-full` e opções
  encurtadas (o select mede a largura pela maior opção).

### Tipografia
- Corpo: 16 px. Secundário: 13–14 px. Evite 10–11 px, exceto rótulos curtos
  do menu inferior.
- Títulos de componente: 16–20 px. Título de página: 28 px no celular
  (`PageHeader`), maior a partir de `md`.
- Campos (`input`, `select`, `textarea`) têm **16 px no celular**, senão o iOS
  dá zoom ao focar (regra global em globals.css).

### Toque
- Alvos de toque ≥ 44 × 44 px. `Button` já usa `h-11` no celular (`h-10` a
  partir de `md`); ícones `size-11`. Para ícones visualmente menores, use
  `.touch-target` (amplia a área clicável sem mudar o desenho).
- **Nada só no hover.** Ações (excluir, definir capa, editar) ficam visíveis em
  telas de toque; podem aparecer no hover apenas com
  `[@media(hover:hover)]:opacity-0 …group-hover:opacity-100` e sempre com
  `focus-visible`/`group-focus-within`.

### Layout e altura
- Use `dvh`/`svh`, nunca `100vh`/`h-screen` para telas cheias (a barra do
  navegador móvel muda de tamanho).
- Áreas seguras: `.px-safe`, `env(safe-area-inset-*)`, `.pb-nav` (conteúdo
  acima do menu inferior), `.bottom-nav-offset` (elementos fixos acima do menu).
- O zoom do navegador **não** pode ser bloqueado (`maximum-scale`,
  `user-scalable=no` são proibidos).

### Diálogos
`DialogContent` já vira **bottom sheet** no celular: preso na base, altura
máxima `100dvh` menos a área segura, rolagem interna, alça, botão fechar de
44 px e rodapé com botões de 44 px. A partir de `sm` fica centralizado. Não
sobrescreva `max-h` por instância.

### Formulários
- Uma coluna no celular; rótulo acima do campo.
- O menu inferior se esconde enquanto um campo está em foco (teclado aberto).
- Formulários longos usam `useUnsavedChanges(dirty)`
  (`src/lib/hooks/use-unsaved-changes.ts`): pergunta antes de recarregar,
  fechar a aba ou seguir um link interno. Não guarda nada.
- Rascunhos locais só onde já existiam (registro rápido da Home). Não crie
  rascunhos de conteúdo íntimo em `localStorage` sem decisão explícita: o
  aparelho pode ser compartilhado.

### Imagens e vídeos
`next/image` com `fill` + `object-cover` em grades (quadrado ou proporção fixa
com `aspect-*`), `object-contain` na visualização em tela cheia. Vídeos:
`max-h-[70dvh] object-contain`. Nunca deformar.

### Movimento
Respeite `prefers-reduced-motion` (globals.css desliga animações e transições
e mostra imediatamente os itens com `.stagger`).

---

## 2. Navegação

Menu inferior (celular), dock flutuante (desktop):

**Início · Memórias · [ + Criar ] · Calendário · Espaço**

- **Criar** abre uma folha com ações rápidas: memória, nota, data especial,
  cápsula, sonho, card. Só aparece para quem pode escrever no espaço.
- **Espaço** (`/more`, "Nosso espaço") reúne o que é secundário: cápsulas,
  retrospectivas, notas, sonhos, conversas (só em espaços compartilhados),
  resumo, configurações, armazenamento, lixeira, espaços, perfil e tema.
- Cabeçalhos de página: `PageHeader` (`src/components/layout/page-header.tsx`).

---

## 3. PWA

- Manifesto em `src/app/manifest.ts` (`/manifest.webmanifest`); ícones gerados
  em `src/app/pwa-icon/[file]` (192, 512, maskable 512, Apple 180).
- Manifesto e ícones são públicos e não passam pela sessão no middleware.
- Dica de instalação discreta (`install-hint.tsx`): só no celular, só fora do
  modo instalado, a partir da 3ª visita; "Agora não" adia por 30 dias.
- **Sem service worker** e **sem cache offline**. Fotos, vídeos e textos são
  privados e protegidos por RLS e URLs assinadas; não devem ficar em cache no
  aparelho. Um service worker futuro, se houver, só pode guardar os arquivos
  estáticos do app (`/_next/static`) e nunca respostas autenticadas.

---

## 4. Testes

### Laboratório de layout
`/dev/ui-lab` renderiza os componentes reais com **dados fictícios extremos**
(texto de 5.000 caracteres, palavras e URLs sem espaço, emojis, títulos
enormes). Existe só em `next dev`: em produção responde 404 e o middleware só
o libera fora de produção. Não lê nem grava dados reais.

### Playwright
`tests/e2e/responsive.spec.ts` + `playwright.config.ts`. Para cada largura
(320, 360, 375, 390, 393, 414, 430, 768, 1024, 1440) verifica:

- sem rolagem horizontal e sem elementos fora da tela;
- "Ler mais" / "Mostrar menos";
- diálogo dentro da tela, com rolagem interna, fechando com Esc;
- menu inferior com rótulos inteiros e alvos ≥ 44 px (< 768 px);
- campos com 16 px (< 768 px);
- zoom não bloqueado; manifesto e ícones válidos.

O Playwright **não** está em `package.json`. Para rodar:

```bash
npm i --no-save @playwright/test@1
npx playwright install chromium webkit
npx playwright test
```

No GitHub, `.github/workflows/responsive.yml` roda os testes em PRs para
`main` (e manualmente), em Chromium e WebKit.

### Matriz de navegadores e aparelhos

| Ambiente | Situação |
|---|---|
| Chromium (emulação de viewport no navegador embutido) | Verificado manualmente no laboratório nas 10 larguras |
| Chromium e WebKit via Playwright | Spec escrito; **ainda não executado** (depende da instalação) |
| Safari no iPhone real | **Pendente** |
| Chrome no Android real | **Pendente** |
| Samsung Internet, Firefox Android | **Pendente** |
| PWA instalado (Android e iOS) | **Pendente** |
| Telas autenticadas com dados reais | **Pendente** (o laboratório cobre os componentes, não as páginas com Supabase) |

Emulação de viewport não reproduz teclado virtual, barra dinâmica do Safari,
áreas seguras reais, gestos nem desempenho de aparelho. Esses pontos só valem
como verificados depois de testados em aparelho.

---

## 5. Auditoria (dezembro de 2026)

### Causa da quebra horizontal em "memórias passadas" (Histórias)
1. Itens de `grid` com `min-width: auto` e textos com `break-words`: uma
   palavra ou URL longa definia a largura mínima da coluna e empurrava a
   página. Corrigido com `.grid > * { min-width: 0 }` e `.text-user` /
   `.break-anywhere` (`overflow-wrap: anywhere`).
2. `<select>` de períodos/notas com a largura da maior opção. Corrigido com
   `min-w-0 max-w-full` e opções encurtadas.
3. Lista "Frase do card" mostrando notas inteiras. Agora resume em 4 linhas.

### Outras correções
- Mesmas regras de texto em notas, perspectivas, cápsulas, cartas, sonhos,
  calendário, conversas, cards de memória, lixeira, armazenamento.
- Diálogos viraram bottom sheet com altura e rolagem corretas; menus suspensos
  limitados à tela.
- Botões, campos e ícones com alvos de 44 px; campos com 16 px no celular.
- Ações de fotos (capa, compartilhar, remover) e de notas não dependem mais de
  hover.
- Visualizador de fotos: deslizar para trocar, deslizar para baixo para
  fechar, contador, foco gerenciado, rolagem da página travada, área segura.
- Editor de cards: prévia limitada a 56dvh no celular, abas roláveis com snap,
  controles de 44 px.
- Detalhe da memória: título, local e etiquetas quebram; cartão de texto com
  respiro menor no celular.
- Login e telas cheias com `dvh`; viewport com `viewport-fit=cover` e sem
  bloqueio de zoom.
- Aviso de alterações não salvas em "Nova/editar memória" e "Nova cápsula".

### Ainda não feito (próximos passos)
- Aplicar `PageHeader` a todas as páginas (hoje: "Nosso espaço" e laboratório).
- Revisar em aparelho real: teclado sobre campos em diálogos, barra dinâmica
  do Safari, gestos do visualizador de fotos.
- Estados vazios e esqueletos de carregamento revisados tela a tela.
- Medir LCP/INP/CLS em produção (Vercel Speed Insights ou similar exige
  decisão, pode ter custo).
- Editor de cards no estilo Stories (prévia fixa + painel inferior) se o uso
  real mostrar que a rolagem atual atrapalha.
