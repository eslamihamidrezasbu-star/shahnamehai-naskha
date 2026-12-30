"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, CircleAlert, LoaderCircle } from "lucide-react";
import { listBooks } from "@/lib/client/api";
import { importBook, type ImportItem } from "@/lib/client/importBooks";
import { useLanguage } from "@/lib/client/i18n";

type Row = {
  file: ImportItem;
  status: "waiting" | "running" | "added" | "updated" | "duplicate" | "restored" | "failed" | "canceled";
  message?: string;
};
type Batch = { rows: Row[]; index: number; progress: number; busy: boolean };

export function useImportQueue(finish: (id?: string) => Promise<void>) {
  const { tr } = useLanguage();
  const [batch, setBatch] = useState<Batch>();
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const stop = useRef(false);
  const running = useRef(false);
  const start = async (files: ImportItem[], shelf: string) => {
    if (!files.length || running.current) return;
    running.current = true;
    setNotice("");
    stop.current = false;
    const rows: Row[] = files.map(file => ({ file, status: "waiting" }));
    let selected: string | undefined;
    setBatch({ rows: [...rows], index: 0, progress: 0, busy: true });
    try {
      const known = await listBooks();
      for (const [index, row] of rows.entries()) {
        if (stop.current) { rows[index] = { ...row, status: "canceled" }; continue; }
        rows[index] = { ...row, status: "running" };
        const progress = (p: number) => setBatch({ rows: [...rows], index, progress: p, busy: true });
        progress(0);
        try {
          const { file, details } = await row.file.load();
          const { status, book } = await importBook(file, known, shelf, progress, details, row.file);
          await row.file.imported?.();
          if (!selected || status !== "duplicate") selected = book.id;
          rows[index] = { ...row, status, message: status === "duplicate" ? book.title : undefined };
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") {
            rows[index] = { ...row, status: "canceled", message: err.message };
            continue;
          }
          const msg = (err as Error).message;
          rows[index] = { ...row, status: "failed", message: /password/i.test(msg)
            ? tr("PDF защищён паролем — снимите защиту и попробуйте снова.") : tr("Не удалось добавить книгу: {0}", tr(msg)) };
        }
      }
      await finish(selected);
    } catch (err) {
      rows.forEach((row, i) => {
        if (row.status === "waiting") rows[i] = { ...row, status: "failed", message: (err as Error).message };
      });
    } finally {
      running.current = false;
      if (rows.length === 1 && selected) {
        const row = rows[0];
        if (row.status === "updated") setNotice(tr("Карточка обновлена") + " · " + row.file.name);
        if (row.status === "duplicate") setNotice(tr("Уже на полке") + " · " + row.message);
        if (row.status === "restored") setNotice(tr("Из корзины") + " · " + row.file.name);
        setBatch(undefined);
      } else setBatch({ rows, index: rows.length, progress: 0, busy: false });
    }
  };
  return { batch, start, notice, cancel: () => { stop.current = true; }, close: () => setBatch(undefined) };
}

export function ImportQueue({ batch, cancel, close, retry }: {
  batch: Batch; cancel: () => void; close: () => void; retry: (files: ImportItem[]) => void;
}) {
  const { tr } = useLanguage();
  const { rows, index, progress, busy } = batch;
  const [stopping, setStopping] = useState(false);
  const failed = busy ? [] : rows.filter(r => r.status === "failed" || r.status === "canceled");
  const labels = { waiting: tr("В очереди"), running: Math.floor(progress * 100) + "%",
    added: tr("Добавлена"), updated: tr("Карточка обновлена"), restored: tr("Из корзины"), duplicate: tr("Уже на полке"),
    failed: tr("Ошибка"), canceled: tr("Отменено") };
  const percent = Math.floor(100 * (index + progress) / rows.length);
  return <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4">
    <section role="dialog" aria-modal aria-label={tr("Импорт книг")}
      className="glass rise thin-scroll flex max-h-[88dvh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-3xl p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-['Playfair_Display'] text-2xl">{tr("Импорт книг")}</h2>
        <span className="text-sm tabular-nums text-[#ebd4a1]">{busy ? index + 1 : index} / {rows.length}</span>
      </div>
      {busy ? <div role="status">
        <p className="truncate text-sm">{tr("Переплетаем «{0}»…", rows[index].file.name)}</p>
        <progress className="mt-2 h-1.5 w-full accent-[#d8bc7a]" value={percent} max={100} />
      </div> : <p role="status" className="text-sm text-[#ebd4a1]">{tr("Добавлено {0} · Дубликатов {1} · Пропущено {2}",
        rows.filter(r => r.status === "added" || r.status === "restored").length,
        rows.filter(r => r.status === "duplicate").length, failed.length)}{rows.some(r => r.status === "updated") && " · " + tr("Карточка обновлена") + " × " + rows.filter(r => r.status === "updated").length}</p>}
      <ol className="thin-scroll min-h-16 overflow-y-auto text-sm">
        {(busy ? rows.slice(Math.max(0, index - 3), index + 8) : rows).map(({ file, status, message }, i) => {
          const Icon = status === "failed" ? CircleAlert : status === "duplicate" ? Copy : status === "running" ? LoaderCircle : Check;
          return <li key={i} className="border-t border-white/10 py-2">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate" title={file.name}>{file.name}</span>
              <span className={status === "failed" ? "text-red-200" : "text-white/65"}>{labels[status]}</span>
              {status !== "waiting" && status !== "canceled" && <Icon size={15} className={status === "running" ? "animate-spin" : "text-[#d8bc7a]"} />}
            </div>
            {message && <p className="mt-1 break-words text-xs text-white/65">{message}</p>}
          </li>;
        })}
      </ol>
      <div className="flex flex-wrap justify-end gap-2">
        {busy ? <button className="btn-ghost" disabled={stopping} onClick={() => { cancel(); setStopping(true); }}>
          {stopping ? tr("Завершаем текущую книгу…") : tr("Остановить очередь")}</button> : <>
          {!!failed.length && <button className="btn-ghost" onClick={() => { setStopping(false); retry(failed.map(r => r.file)); }}>{tr("Повторить пропущенные")}</button>}
          <button autoFocus className="btn-gold" onClick={close}>{tr("Готово")}</button>
        </>}
      </div>
    </section>
  </div>;
}
