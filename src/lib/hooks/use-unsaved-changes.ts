"use client";

import { useCallback, useEffect, useRef } from "react";

const MESSAGE = "Você tem alterações que ainda não foram salvas. Sair mesmo assim?";

/**
 * Avisa antes de perder um formulário preenchido: ao recarregar ou fechar a
 * aba (`beforeunload`) e ao tocar em um link interno do app. Não guarda nada
 * — só pergunta. Devolve `confirmLeave()` para botões como "Cancelar".
 *
 * Desligue (`dirty = false`) logo antes de navegar após salvar.
 */
export function useUnsavedChanges(dirty: boolean) {
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  useEffect(() => {
    if (!dirty) return;

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // Exigido por navegadores antigos; o texto não é exibido.
      e.returnValue = "";
    };

    const onClick = (e: MouseEvent) => {
      if (!dirtyRef.current || e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      if (!window.confirm(MESSAGE)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    // Captura: roda antes do <Link> do Next iniciar a navegação.
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);

  return useCallback(() => !dirtyRef.current || window.confirm(MESSAGE), []);
}
