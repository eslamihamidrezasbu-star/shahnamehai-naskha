"use client";

import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import type { BookMeta } from "@/lib/types";
import { useLanguage } from "@/lib/client/i18n";
import { unlockLocal, pauseSync, authorized, canSync, disconnect, privateEdition, project, savedCode, site } from "@/lib/client/privacy";
import { clearLocalHistory } from "@/lib/client/browser";
import { unfinishedErase, eraseDevice, eraseRemote } from "@/lib/client/erase";

export function Privacy({ books, sync }: { books: BookMeta[]; sync: () => void }) {
  const { tr } = useLanguage();
  const [secret, setSecret] = useState("");
  const [hash, choose] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, fail] = useState(false);
  const active = authorized();
  const [pending, setPending] = useState<Awaited<ReturnType<typeof unfinishedErase>>>(null);
  useEffect(() => {
    if (active) void unfinishedErase().then(setPending).catch(() => fail(true));
  }, [active]);
  const provider = process.env.NEXT_PUBLIC_BOOKWORM_PRIVATE === "true" ? "" : site ? "Google Firestore · " + project : location.origin;
  async function erase(kind: "all" | "history" | "book" | "device" | "local", hashToErase = hash) {
    const name = books.find(book => book.sha256 === hashToErase)?.title || "";
    const warning = kind === "local" ? tr("Очистить историю правок локальной библиотеки") : kind === "device" ? tr("Будут удалены все профили Bookworm этого сайта, файлы, коды, настройки и неотправленные изменения в этом браузере. Серверные копии останутся.") : tr("Необратимое действие для {0}. Сначала синхронизируйте все устройства.", provider) +
      "\n" + tr(kind === "book" ? "Стереть пометки и прогресс книги здесь и на сервере" : kind === "history" ? "Стереть историю правок на сервере" : "Удалить библиотеку с сервера и отозвать код") +
      (kind === "book" ? " · " + name : "") + (kind !== "all" ? "\n" + tr("Код доступа изменится. Сохраните его в окне синхронизации после перезапуска.") + "\n" + tr("Другие устройства потребуется подключить заново и добавить книги из файлов. Сохраните текущий код до завершения удаления.") : "");
    if (prompt(warning + "\n" + tr("Для подтверждения введите DELETE")) !== "DELETE") return;
    setBusy(true);
    fail(false);
    try {
      if (kind === "local") { await clearLocalHistory(); location.reload(); }
      else if (kind === "device") await eraseDevice();
      else await eraseRemote(kind, kind === "book" ? hashToErase : undefined);
    } catch { fail(true); setBusy(false); }
  }
  return <fieldset disabled={busy} className="mt-4 space-y-3 border-t border-white/15 pt-4 text-sm text-white/80">
    <h3 className="flex items-center gap-2 text-[#ebd4a1]"><ShieldCheck size={18} />{tr("Конфиденциальность")}</h3>
    <p>{privateEdition ? "Bookworm Private" : active ? provider : savedCode() ? tr("Синхронизация приостановлена. Откройте настройки синхронизации для подключения.") : tr("Книги и пометки хранятся на этом устройстве.")}</p>
    {!privateEdition && <p className="text-xs">{tr("Поиск в Open Library и импорт из сети обращаются к внешним серверам по вашему запросу.")}</p>}
    {canSync && <button className="btn-ghost" onClick={sync}>{tr("Синхронизация")}</button>}
    {active && <button className="btn-ghost" onClick={() => {
      pauseSync();
      location.reload();
    }}>{tr("Приостановить синхронизацию")}</button>}
    {!savedCode() && <details className="space-y-2">
      <summary className="cursor-pointer">{tr("Открыть профиль без синхронизации")}</summary>
      <input type="password" className="field w-full" autoComplete="off" value={secret}
        placeholder={tr("Вставьте секретный код")} onChange={e => setSecret(e.target.value)} />
      <button className="btn-ghost" disabled={!secret} onClick={() => {
        if (!unlockLocal(secret)) alert(tr("Неверный код"));
      }}>{tr("Войти")}</button>
    </details>}
    {!!savedCode() && <button className="btn-ghost" onClick={() => { if (confirm(tr("Сохраните код. Профиль останется на устройстве, для возврата понадобится код. Продолжить?"))) disconnect(); }}>{tr("Заблокировать профиль")}</button>}
    {active && pending && <button className="btn-gold" onClick={() => erase(pending.kind, pending.hash)}>{tr("Продолжить прерванное удаление")}</button>}
    <details className="space-y-2">
      <summary className="cursor-pointer text-amber-100">{tr("Управление удалением данных")}</summary>
      <p className="text-xs">{tr("Сначала сохраните копию и закройте другие окна. Копии на других устройствах и в резервных архивах сохраняются.")}</p>
      {!savedCode() && <button className="btn-ghost" onClick={() => erase("local")}>{tr("Очистить историю правок локальной библиотеки")}</button>}
      {active && !pending && <>
        <select aria-label={tr("Стереть пометки и прогресс книги здесь и на сервере")} className="field w-full" value={hash} onChange={e => choose(e.target.value)}>
          <option value="">{tr("Стереть пометки и прогресс книги здесь и на сервере")}</option>
          {books.filter(b => b.sha256).map(b => <option key={b.id} value={b.sha256!}>{b.title}</option>)}
        </select>
        <button disabled={!hash} className="btn-ghost disabled:opacity-40" onClick={() => erase("book")}>{tr("Стереть пометки и прогресс книги здесь и на сервере")}</button>
        <button className="btn-ghost" onClick={() => erase("history")}>{tr("Стереть историю правок на сервере")}</button>
        <button className="btn-ghost text-red-200" onClick={() => erase("all")}>{tr("Удалить библиотеку с сервера и отозвать код")}</button>
      </>}
      <button className="btn-ghost text-red-200" onClick={() => erase("device")}>{tr("Стереть все библиотеки Bookworm на устройстве")}</button>
    </details>
    {busy && <p role="status">{tr("Удаление… Не закрывайте окно.")}</p>}
    {failed && <p role="alert">{tr("Не удалось завершить удаление. Закройте другие окна, проверьте сеть и сохранение правок. Повторите то же действие.")}</p>}
  </fieldset>;
}
