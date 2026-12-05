/**
 * Отдельное приложение (не во фрейме артефакта): офлайн-кэш и установка на экран.
 * Во фрейме и в разработке ничего не делает.
 */
export const standalonePage = (() => {
  try {
    return window.self === window.top;
  } catch {
    return false;
  }
})();

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();

export function canInstall() {
  return !!deferred;
}
export function onInstallChange(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export async function install() {
  if (!deferred) return false;
  await deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  listeners.forEach((f) => f());
  return outcome === 'accepted';
}

export function initPwa() {
  if (!standalonePage || !import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    listeners.forEach((f) => f());
  });
  // просим браузер не вычищать сохранения при нехватке места и в Safari через 7 дней без визитов
  navigator.storage?.persist?.().catch(() => undefined);
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  });
}

/** Скачать текст файлом; во фрейме артефакта загрузки запрещены — тогда false */
export function downloadText(name: string, text: string): boolean {
  if (!standalonePage) return false;
  try {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}
