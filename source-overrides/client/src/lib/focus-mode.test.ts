import { describe, expect, it, vi } from 'vitest';
import { FOCUS_MODE_STORAGE_KEY, isFocusModeShortcut, readFocusMode, subscribeFocusMode, writeFocusMode } from './focus-mode';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => Array.from(data.keys())[index] ?? null,
    removeItem: (key: string) => { data.delete(key); },
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

// O predicado só lê modificadores, tecla e alvo; um objeto simples basta e
// mantém o teste independente do ambiente (node, sem DOM).
function keyEvent(init: { altKey?: boolean; shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; key?: string; target?: EventTarget | null }): KeyboardEvent {
  return {
    altKey: false, shiftKey: false, ctrlKey: false, metaKey: false, key: '', target: null,
    ...init,
  } as unknown as KeyboardEvent;
}

describe('focus mode preference', () => {
  it('defaults to off and round-trips through storage', () => {
    const storage = memoryStorage();
    expect(readFocusMode(storage)).toBe(false);
    writeFocusMode(true, storage, null);
    expect(storage.getItem(FOCUS_MODE_STORAGE_KEY)).toBe('1');
    expect(readFocusMode(storage)).toBe(true);
    writeFocusMode(false, storage, null);
    expect(storage.getItem(FOCUS_MODE_STORAGE_KEY)).toBeNull();
    expect(readFocusMode(storage)).toBe(false);
  });

  it('survives a storage that throws (private browsing)', () => {
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => { throw new Error('denied'); } } as unknown as Storage;
    expect(readFocusMode(broken)).toBe(false);
    expect(() => writeFocusMode(true, broken, null)).not.toThrow();
  });

  it('notifies subscribers on write and stops after unsubscribe', () => {
    const storage = memoryStorage();
    const target = new EventTarget();
    const listener = vi.fn();
    const unsubscribe = subscribeFocusMode(listener, target, storage);
    writeFocusMode(true, storage, target);
    expect(listener).toHaveBeenLastCalledWith(true);
    writeFocusMode(false, storage, target);
    expect(listener).toHaveBeenLastCalledWith(false);
    unsubscribe();
    writeFocusMode(true, storage, target);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('syncs from storage events (another tab)', () => {
    const storage = memoryStorage();
    const target = new EventTarget();
    const listener = vi.fn();
    subscribeFocusMode(listener, target, storage);
    storage.setItem(FOCUS_MODE_STORAGE_KEY, '1');
    const event = new Event('storage') as StorageEvent;
    Object.defineProperty(event, 'key', { value: FOCUS_MODE_STORAGE_KEY });
    target.dispatchEvent(event);
    expect(listener).toHaveBeenLastCalledWith(true);
  });
});

describe('focus mode shortcut (Alt+Shift+F)', () => {
  it('accepts Alt+Shift+F outside editable fields', () => {
    expect(isFocusModeShortcut(keyEvent({ altKey: true, shiftKey: true, key: 'F' }))).toBe(true);
    expect(isFocusModeShortcut(keyEvent({ altKey: true, shiftKey: true, key: 'f' }))).toBe(true);
  });

  it('rejects other combinations', () => {
    expect(isFocusModeShortcut(keyEvent({ key: 'f' }))).toBe(false);
    expect(isFocusModeShortcut(keyEvent({ altKey: true, key: 'F' }))).toBe(false);
    expect(isFocusModeShortcut(keyEvent({ shiftKey: true, key: 'F' }))).toBe(false);
    expect(isFocusModeShortcut(keyEvent({ altKey: true, shiftKey: true, ctrlKey: true, key: 'F' }))).toBe(false);
    expect(isFocusModeShortcut(keyEvent({ altKey: true, shiftKey: true, key: 'x' }))).toBe(false);
  });

  it('ignores the shortcut while typing in an editable field', () => {
    const input = { closest: (selector: string) => (selector.includes('input') ? input : null) } as unknown as EventTarget;
    expect(isFocusModeShortcut(keyEvent({ altKey: true, shiftKey: true, key: 'F', target: input }))).toBe(false);
    const plain = { closest: () => null } as unknown as EventTarget;
    expect(isFocusModeShortcut(keyEvent({ altKey: true, shiftKey: true, key: 'F', target: plain }))).toBe(true);
  });
});
