"use client";

import { loadVault, remember, project, sessionOnly, authorized } from "@/lib/client/privacy";
import { serviceMessage, useLanguage } from "@/lib/client/i18n";
import { useState } from "react";
import { basePath, cloudCode, switchLibrary } from "@/lib/client/api";
import { connectCloudKey } from "@/lib/client/rotation";
import { RotateCode } from "./RotateCode";
import { migrateLibrary } from "@/lib/client/migration";
import LegacyFiles from "./LegacyFiles";
import Modal from "./Modal";
import type { SyncDialogProps } from "./SyncDialog";

export default function CloudDialog({ onClose, input, setInput }: SyncDialogProps) {
  const { tr } = useLanguage();
  const [code, setCode] = useState(cloudCode);
  const [status, setStatus] = useState("");
  const [tab, setTab] = useState(sessionOnly);
  const [busy, setBusy] = useState(false);
  const [migrate, setMigrate] = useState(false);
  const [reveal, setReveal] = useState(false);

  async function run(action: "create" | "connect" | "import") {
    if (!navigator.onLine) return setStatus(tr("Для этого действия нужен интернет."));
    setBusy(true);
    setStatus(tr("Подключение…"));
    try {
      const cloud = await loadVault();
      const key = action === "create" ? cloud.newCode() : action === "connect" ? cloud.normalize(input) : code!;
      if (action === "connect") await connectCloudKey(key);
      else await cloud.connectVault(key, action === "create");
      if (action === "create" || (action === "connect" && migrate)) {
        remember(key, tab);
        setCode(key);
        setMigrate(false);
        setReveal(true);
      }
      let count = 0;
      if (action === "import" || migrate) {
        count = (await migrateLibrary("browser", p => setStatus(tr("Перенос книг · ") + Math.round(p * 100) + "%"))).length;
      }
      if (action === "connect") { remember(key, tab); return location.reload(); }
      setStatus(action === "import" ? tr("Добавлено книг — ") + count : tr("Библиотека создана. Сохраните код в надёжном месте."));
    } catch (e) {
      setStatus(serviceMessage(e, "Не удалось завершить синхронизацию. Проверьте сеть и повторите попытку."));
    } finally { setBusy(false); }
  }

  async function copy(link: boolean) {
    try {
      await navigator.clipboard.writeText(link ? location.origin + basePath + "/#sync=" + code : code!);
      setStatus(link ? tr("Личная ссылка скопирована") : tr("Код скопирован"));
    } catch { setReveal(true); setStatus(tr("Скопируйте код вручную.")); }
  }

  return <Modal title={tr("Синхронизация")} onClose={() => { if (!busy) onClose(); }}>
    <div className="space-y-4 text-sm leading-relaxed text-white/75">
      <p className="text-[#ebd4a1]">Google Firestore · {project}</p>
      <p>{tr("Google видит ваш IP, адрес сайта и время запросов. Прогресс, заметки и история шифруются на устройстве. При сбое SDK может проверить связь с Google.")}</p>
      <p>{tr("Файлы и названия остаются здесь. Сервис видит идентификатор книги. В старых библиотеках это SHA-256 файла до смены кода. На другом устройстве добавьте тот же файл.")}</p>
      <p>{tr("Коллекции, серии, жанры и теги хранятся на этом устройстве. Для переноса используйте «Копию библиотеки».")}</p>
      <p className="text-[#f3d99a]">{tr("Код и ссылка дают доступ к пометкам и прогрессу. Храните их в тайне. Восстановить утраченный код нельзя.")}</p>
      <fieldset disabled={busy} className="space-y-4 disabled:opacity-60">
        {!code && <label className="flex gap-2"><input type="checkbox" checked={tab} onChange={e => setTab(e.target.checked)} />{tr("Хранить код только в этой вкладке")}</label>}
        {code && !authorized() && <button className="btn-gold" onClick={() => {remember(code); location.reload();}}>{tr("Разрешить и возобновить синхронизацию")}</button>}
        {code ? <>
          <p className="text-[#f3d99a]">{tr("Код синхронизации")}</p>
          <button className="cursor-pointer underline" onClick={() => setReveal(!reveal)}>{reveal ? tr("Скрыть код") : tr("Показать код")}</button>
          {reveal && <div className="select-all break-all rounded-xl bg-black/35 p-3 font-mono text-white">{code.match(/.{1,8}/g)?.join("-")}</div>}
          <div className="flex flex-wrap gap-2">
            <button className="btn-gold" onClick={() => copy(false)}>{tr("Копировать код")}</button>
            <button className="btn-ghost" onClick={() => copy(true)}>{tr("Личная ссылка")}</button>
          </div>
          {authorized() && <><RotateCode code={code} busy={busy} setBusy={setBusy} changed={next => {
            setCode(next);
            setReveal(true);
            setInput("");
            setStatus("");
          }} />
          <button className="btn-ghost w-full" onClick={() => run("import")}>{tr("Подключить местные книги")}</button>
          <p>{tr("Файлы скопируются в профиль на этом устройстве. В облако отправятся только данные чтения.")}</p>
          <LegacyFiles /></>}
          <button className="cursor-pointer underline" onClick={() => {
            if (confirm(tr("Код сохранён? Чтобы вернуться в облачную библиотеку, его нужно будет ввести снова."))) switchLibrary();
          }}>{tr("Отключить это устройство")}</button>
        </> : <>
          <label className="flex items-start gap-3"><input className="mt-1" type="checkbox" checked={migrate} onChange={e => setMigrate(e.target.checked)}/>
            {tr("Подключить книги из этого браузера и синхронизировать их пометки и прогресс.")}</label>
          <button className="btn-gold w-full" onClick={() => run("create")}>{tr("Создать облачную библиотеку")}</button>
        </>}
        <div className="space-y-2 border-t border-white/15 pt-4">
          <label htmlFor="library-code">{tr("Код с другого устройства")}</label>
          <input type="password" id="library-code" autoComplete="off" className="field w-full" value={input} placeholder={tr("Вставьте секретный код")} onChange={e => setInput(e.target.value)}/>
          <button disabled={!input} className="btn-ghost w-full" onClick={() => {
            if (!code || confirm(tr("Переключиться на другую библиотеку? Сохраните текущий код перед переключением."))) void run("connect");
          }}>{tr("Подключить библиотеку")}</button>
        </div>
      </fieldset>
      <p role="status" className="text-[#f3d99a]">{status}</p>
    </div>
  </Modal>;
}
