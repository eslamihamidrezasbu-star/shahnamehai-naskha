"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, WifiOff } from "lucide-react";
import { syncClosedBooks } from "@/lib/client/journal";
import { basePath } from "@/lib/client/api";
import { useLanguage } from "@/lib/client/i18n";

import { watchUpdates } from "./AppUpdate";
import { followReleases, ReleaseSettings } from "./Releases";

type InstallEvent = Event & { prompt(): Promise<void> };
let prompt: InstallEvent | undefined;
let ready = false;
const change = "bookworm:install";
const notify = () => window.dispatchEvent(new Event(change));

function subscribe(fn: () => void) {
  window.addEventListener("online", fn);
  window.addEventListener("offline", fn);
  window.addEventListener(change, fn);
  return () => {
    window.removeEventListener("online", fn);
    window.removeEventListener("offline", fn);
    window.removeEventListener(change, fn);
  };
}
export const useOnline = () => useSyncExternalStore(subscribe, () => navigator.onLine, () => true);

export function OfflineApp() {
  useEffect(followReleases, []);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const retry = (refresh: boolean) => {
      clearTimeout(timer);
      void syncClosedBooks(refresh).catch(() => true).then(failed => {
        if (failed && !stopped) timer = setTimeout(() => retry(false), 15000);
      });
    };
    const reconnect = () => retry(true);
    const focus = () => retry(false);
    reconnect();
    window.addEventListener("online", reconnect);
    window.addEventListener("focus", focus);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("online", reconnect);
      window.removeEventListener("focus", focus);
    };
  }, []);
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const offer = (event: Event) => {
      event.preventDefault();
      prompt = event as InstallEvent;
      notify();
    };
    const installed = () => { prompt = undefined; notify(); };
    window.addEventListener("beforeinstallprompt", offer);
    window.addEventListener("appinstalled", installed);
    let disposed = false;
    let stop: (() => void) | undefined;
    void navigator.serviceWorker.register(basePath + "/sw.js", { scope: basePath + "/", updateViaCache: "none" })
      .then(registration => { if (!disposed) stop = watchUpdates(registration); })
      .catch(() => {});
    void navigator.serviceWorker.ready.then(registration => {
      ready = registration.scope === location.origin + basePath + "/";
      notify();
    });
    return () => {
      disposed = true;
      stop?.();
      window.removeEventListener("beforeinstallprompt", offer);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);
  return null;
}

export function InstallApp() {
  const { tr } = useLanguage();
  const available = useSyncExternalStore(subscribe, () => prompt, () => undefined);
  const cached = useSyncExternalStore(subscribe, () => ready, () => false);
  const [standalone, setStandalone] = useState(() => matchMedia("(display-mode: standalone)").matches);
  const online = useOnline();
  useEffect(() => {
    const installed = () => setStandalone(true);
    window.addEventListener("appinstalled", installed);
    return () => window.removeEventListener("appinstalled", installed);
  }, []);
  return <section className="mt-5 space-y-2 border-t border-white/15 pt-4 text-sm text-white/75">
    <p className="flex items-center gap-2 text-[#ebd4a1]"><WifiOff size={16} />
      {cached ? tr("Bookworm готов к работе без интернета") : tr("Офлайн-запуск пока недоступен")}
    </p>
    {!online && <p>{tr("Нет сети. После подключения правки отправятся автоматически.")}</p>}
    {!standalone && (available ?
      <button className="btn-gold flex items-center gap-2" onClick={async () => {
        prompt = undefined;
        notify();
        await available.prompt();
      }}><Download size={16} />{tr("Установить Bookworm")}</button> :
      <p>{tr("Для установки выберите «Установить приложение» в меню браузера или «Поделиться» → «На экран Домой» в Safari.")}</p>)}
    <ReleaseSettings online={online} cached={cached} />
  </section>;
}
