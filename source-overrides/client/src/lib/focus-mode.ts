// Modo foco do painel Master: oculta as duas colunas laterais do layout
// (menu administrativo à esquerda e navegação da instituição à direita)
// para a área central ocupar a largura total. A preferência é local do
// navegador (localStorage) e vale para todas as telas do painel.

export const FOCUS_MODE_STORAGE_KEY = 'vertice-focus-mode';

const FOCUS_MODE_EVENT = 'vertice:focus-mode-change';

type FocusModeEventTarget = Pick<EventTarget, 'addEventListener' | 'removeEventListener' | 'dispatchEvent'>;

function defaultStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function defaultTarget(): FocusModeEventTarget | null {
  return typeof window === 'undefined' ? null : window;
}

export function readFocusMode(storage: Storage | null = defaultStorage()): boolean {
  try {
    return storage?.getItem(FOCUS_MODE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeFocusMode(enabled: boolean, storage: Storage | null = defaultStorage(), target: FocusModeEventTarget | null = defaultTarget()): void {
  try {
    if (storage) {
      if (enabled) storage.setItem(FOCUS_MODE_STORAGE_KEY, '1');
      else storage.removeItem(FOCUS_MODE_STORAGE_KEY);
    }
  } catch {
    // Sem persistência disponível (ex.: modo privado); o estado em memória continua válido.
  }
  try {
    target?.dispatchEvent(new CustomEvent<boolean>(FOCUS_MODE_EVENT, { detail: enabled }));
  } catch {
    // Ambiente sem eventos (testes/SSR): nada a sincronizar.
  }
}

export function subscribeFocusMode(listener: (enabled: boolean) => void, target: FocusModeEventTarget | null = defaultTarget(), storage: Storage | null = defaultStorage()): () => void {
  if (!target) return () => {};
  const onChange = (event: Event) => {
    const detail = (event as CustomEvent<boolean>).detail;
    listener(typeof detail === 'boolean' ? detail : readFocusMode(storage));
  };
  const onStorage = (event: Event) => {
    const key = (event as StorageEvent).key;
    if (key === null || key === FOCUS_MODE_STORAGE_KEY) listener(readFocusMode(storage));
  };
  target.addEventListener(FOCUS_MODE_EVENT, onChange);
  target.addEventListener('storage', onStorage);
  return () => {
    target.removeEventListener(FOCUS_MODE_EVENT, onChange);
    target.removeEventListener('storage', onStorage);
  };
}

const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable="true"], [contenteditable=""]';

// Alt+Shift+F alterna o modo foco. Não há outro atalho com modificador no
// painel (apenas Escape/Tab nos menus), e o atalho é ignorado enquanto o
// usuário digita em um campo, para nunca disputar com a entrada de texto.
export function isFocusModeShortcut(event: KeyboardEvent): boolean {
  if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) return false;
  if (event.key !== 'F' && event.key !== 'f') return false;
  const target = event.target as HTMLElement | null;
  if (target && typeof target.closest === 'function' && target.closest(EDITABLE_SELECTOR)) return false;
  return true;
}
