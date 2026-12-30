"use client";

import { useEffect, useSyncExternalStore } from "react";
import { ScanText, X } from "lucide-react";
import { dismissScan, restoreScanNavigation, shelfScans } from "@/lib/client/backgroundScans";
import type { PageStore } from "@/lib/client/pageStore";
import { useLanguage } from "@/lib/client/i18n";

function Progress({ store }: { store: PageStore }) {
  const { tr } = useLanguage();
  const { completed, total, status } = useSyncExternalStore(store.scans.subscribe, store.scans.snapshot);
  return <>
    <span className="text-xs text-white/75 tabular-nums">
      {status === "exporting" ? tr("Создание PDF · {0} из {1}", completed, total)
        : tr("Распознавание · {0} из {1}", completed, total)}
    </span>
    <progress aria-label={tr("Распознавание в фоне")} className="mt-1 block h-1 w-full accent-[#e6ca8d]"
      value={completed} max={total} />
  </>;
}

export default function LibraryScans() {
  const { tr } = useLanguage();
  const notices = useSyncExternalStore(shelfScans.subscribe, shelfScans.snapshot, shelfScans.server);
  useEffect(() => { void restoreScanNavigation(); }, []);
  if (!notices.length) return null;
  return (
    <section aria-label={tr("Распознавание в фоне")}
      className="glass relative z-10 mx-3 mb-2 shrink-0 self-end max-h-[30vh] w-[min(320px,calc(100vw-24px))] divide-y divide-white/10 overflow-auto rounded-2xl text-white">
      {notices.map(({ id, title, store, failed, found }) => (
        <div key={id} className="flex items-center gap-3 px-3 py-2.5">
          <ScanText size={18} className="shrink-0 text-[#e6ca8d]" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm" title={title}>{title}</p>
            {store ? <Progress store={store} /> : <p className="text-xs text-white/75" role="status">
              {failed ? tr("Не удалось завершить распознавание или сохранить все страницы.")
                : tr("Готово · Страниц с текстом: {0}", found ?? 0)}
            </p>}
          </div>
          {store ? <button className="cursor-pointer rounded-lg bg-white/10 px-2 py-2 text-xs hover:bg-white/20"
            onClick={() => store.scans.stop()}>{tr("Остановить")}</button> :
            <button className="icon-btn" aria-label={tr("Закрыть")} onClick={() => dismissScan(id)}><X size={16} /></button>}
        </div>
      ))}
    </section>
  );
}
