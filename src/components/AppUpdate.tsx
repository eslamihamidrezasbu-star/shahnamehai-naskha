"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { RefreshCw } from "lucide-react";
import { useLanguage } from "@/lib/client/i18n";
import { hasPendingEdits } from "@/lib/client/outbox";

let waiting: ServiceWorker | null = null;
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
function useWaiting() {
  return useSyncExternalStore(subscribe, () => waiting, () => null);
}

export function watchUpdates(reg: ServiceWorkerRegistration) {
  let installing: ServiceWorker | null = null;
  const refresh = () => {
    waiting = reg.active ? reg.waiting : null;
    listeners.forEach(fn => fn());
  };
  const observe = () => {
    installing?.removeEventListener("statechange", refresh);
    installing = reg.installing;
    installing?.addEventListener("statechange", refresh);
    refresh();
  };
  let checked = Date.now();
  const check = () => {
    refresh();
    if (document.hidden || !navigator.onLine || reg.waiting || reg.installing || Date.now() - checked < 3600000) return;
    checked = Date.now();
    void reg.update().catch(() => {});
  };
  reg.addEventListener("updatefound", observe);
  navigator.serviceWorker.addEventListener("controllerchange", refresh);
  document.addEventListener("visibilitychange", check);
  window.addEventListener("online", check);
  const timer = window.setInterval(check, 3600000);
  observe();
  return () => {
    clearInterval(timer);
    installing?.removeEventListener("statechange", refresh);
    reg.removeEventListener("updatefound", observe);
    navigator.serviceWorker.removeEventListener("controllerchange", refresh);
    document.removeEventListener("visibilitychange", check);
    window.removeEventListener("online", check);
  };
}

export function UpdateIndicator() {
  const { tr } = useLanguage();
  return useWaiting() && <span className="absolute right-0 top-0 size-2 rounded-full bg-[#edc77c]"
    role="img" aria-label={tr("Обновление готово")} title={tr("Обновление готово")} />;
}

export function AppUpdate({ available, settings }: { available: boolean; settings: boolean }) {
  const worker = useWaiting();
  const { tr } = useLanguage();
  const [later, dismiss] = useState<ServiceWorker | null>(null);
  const [message, report] = useState("");
  const [applying, apply] = useState(false);
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), [available]);
  if (applying) return <dialog ref={node => { node?.showModal(); }} onCancel={e => e.preventDefault()}
    className="glass m-auto rounded-xl p-4 text-white backdrop:bg-black/40"><RefreshCw className="animate-spin" aria-label={tr("Обновить сейчас")} /></dialog>;
  if (!worker || !available || (!settings && later === worker)) return null;

  function activate(target: ServiceWorker) {
    if (hasPendingEdits()) return report("Сначала дождитесь сохранения изменений.");
    const channel = new MessageChannel();
    const service = navigator.serviceWorker;
    const done = () => {
      if (service.controller !== target) return;
      clean();
      if (!hasPendingEdits()) location.reload();
    };
    const clean = () => {
      cancel.current = null;
      clearTimeout(timeout);
      channel.port1.close();
      service.removeEventListener("controllerchange", done);
      apply(false);
    };
    const fail = () => { clean(); report("Не удалось обновить приложение. Повторите попытку."); };
    const timeout = window.setTimeout(fail, 15000);
    cancel.current = clean;
    channel.port1.onmessage = event => {
      if (event.data !== "busy") return fail();
      clean();
      report("Закройте другие окна Bookworm и повторите попытку.");
    };
    service.addEventListener("controllerchange", done);
    report("");
    apply(true);
    try { target.postMessage("BOOKWORM_ACTIVATE", [channel.port2]); }
    catch { fail(); }
  }

  return <section role="status" className={settings ? "mt-4 space-y-2 text-sm" :
    "glass fixed top-16 left-1/2 z-40 w-max max-w-[92vw] -translate-x-1/2 space-y-2 rounded-2xl p-4 text-sm"}>
    <p className="flex items-center gap-2 text-[#ebd4a1]"><RefreshCw size={16} />{tr("Обновление готово")}</p>
    {message && <p>{tr(message)}</p>}
    <div className="flex flex-wrap gap-2">
      <button className="btn-gold" disabled={applying} onClick={() => activate(worker)}>{tr("Обновить сейчас")}</button>
      {!settings && <button className="btn-ghost" disabled={applying} onClick={() => dismiss(worker)}>{tr("Позже")}</button>}
    </div>
  </section>;
}
