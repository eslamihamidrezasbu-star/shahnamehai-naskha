"use client";

import { useEffect, useState } from "react";
import { Check, FilePlus2, Link2Off, LoaderCircle } from "lucide-react";
import type { BookMeta, FormatSource } from "@/lib/types";
import { useLanguage } from "@/lib/client/i18n";
import { listBooks } from "@/lib/client/api";
import { formatBytes } from "@/lib/client/storage";
import { chooseFormat, identifyFormat, linkFormat, separateFormat } from "@/lib/client/formats";
import { importBook } from "@/lib/client/importBooks";
import { folderFile, listSources } from "@/lib/client/sources";
import { readCatalog } from "@/lib/client/opds";
import Modal from "./Modal";

type Choice = FormatSource["choices"][number];

async function loadAlternative(source: FormatSource, choice: Choice) {
  const saved = (await listSources()).find(s => s.id === source.sourceId);
  if (saved?.kind === "calibre" && choice.path) {
    if (await saved.handle.requestPermission() === "granted") return folderFile(saved, choice.path);
  }
  if (process.env.NEXT_PUBLIC_BOOKWORM_PRIVATE !== "true" && saved?.kind === "opds" && source.feed) {
    const catalog = await readCatalog(source.feed, AbortSignal.timeout(30000), saved.id);
    const matches = catalog.books.filter(b => source.identifier
      ? b.details?.publication?.identifier === source.identifier
      : b.details?.title === source.title && b.details?.author === source.author);
    const item = matches.length === 1 && (matches[0].formats ?? matches).find(b =>
      b.name.toLowerCase().endsWith("." + choice.format));
    if (item) return (await item.load()).file;
  }
}

export default function Formats({ members, selected, cards, refresh, close }: {
  members: BookMeta[]; selected: BookMeta; cards: BookMeta[];
  refresh: () => Promise<void>; close: () => void;
}) {
  const { tr, language } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(20);
  const primary = members[0];
  useEffect(() => {
    if (primary.format) return;
    let live = true;
    void identifyFormat(primary).then(() => live && void refresh())
      .catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [primary, refresh]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await action(); }
    catch (e) { setError((e as Error).message); }
    finally { await refresh(); setBusy(false); }
  }
  const formats = new Set(members.flatMap(b => b.format ? [b.format] : []));
  async function add(file?: File) {
    if (!file) throw new Error(tr("Откройте источник и импортируйте файл вручную."));
    const known = new Set(formats);
    for (const member of members) if (!member.format) known.add(await identifyFormat(member));
    const result = await importBook(file, await listBooks(), primary.shelf ?? "", () => {}, {}, undefined, known);
    if (members.some(b => b.id === result.book.id)) throw new Error(tr("Этот формат уже есть в карточке."));
    await linkFormat(primary.id, result.book.id);
  }
  const candidates = cards.filter(b => b.id !== primary.id && !b.linkedHashes?.length &&
    (!b.format || !formats.has(b.format)) &&
    [b.title, b.author, b.format].join(" ").toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => Number(b.title === primary.title) - Number(a.title === primary.title));
  const source = primary.formatSource;
  return <Modal title={tr("Форматы книги")} onClose={() => { if (!busy) close(); }}>
    <fieldset className="min-w-0 space-y-3 text-sm" disabled={busy}>
      <strong className="block break-words text-[#ebd4a1]">{primary.title}</strong>
      <p className="text-white/70">{tr("Выберите формат для чтения. У каждого файла свои пометки и прогресс.")}</p>
      <div role="radiogroup" aria-label={tr("Формат")}>
        {members.map(b => <div key={b.id} className="flex items-center gap-2 border-b border-white/10 py-2">
          <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
            <input type="radio" name="format" className="accent-[#ebd4a1]" checked={b.id === selected.id}
              onChange={() => void run(() => chooseFormat(primary, b))} />
            <span className="min-w-0">
              <strong>{b.format?.toUpperCase() ?? "…"}</strong> · {formatBytes(b.size, language)}
              <span className="block truncate text-xs text-white/65">{b.title} · {b.lastPage} / {b.pageCount}</span>
            </span>
          </label>
          {b !== primary && <button className="icon-btn" title={tr("Отсоединить")}
            aria-label={tr("Отсоединить") + " " + b.format?.toUpperCase()}
            onClick={() => void run(() => separateFormat(primary, b))}><Link2Off size={17} /></button>}
        </div>)}
      </div>
      {error && <p role="alert" className="break-words text-red-200">{error}</p>}
      {busy && <LoaderCircle role="status" className="mx-auto animate-spin" size={18} />}
      {source && source.choices.filter(c => !formats.has(c.format)).map((choice, i) =>
        <button key={i} className="btn-ghost mr-1" onClick={() => void run(async () =>
          add(await loadAlternative(source, choice)))}>{tr("Добавить")} {choice.format.toUpperCase()}
          {choice.size ? " · " + formatBytes(choice.size, language) : ""}</button>)}
      <label className="btn-ghost flex w-full cursor-pointer items-center justify-center gap-2 focus-within:ring">
        <FilePlus2 size={16} />{tr("Добавить файл с устройства")}
        <input type="file" accept=".epub,.fb2,.pdf,.cbz,.txt" className="sr-only" onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void run(() => add(file));
        }} />
      </label>
      <details>
        <summary className="cursor-pointer py-1 text-[#ebd4a1]">{tr("Связать с книгой на полке")}</summary>
        <input type="search" className="field my-2" value={query} placeholder={tr("Поиск")}
          onChange={e => { setQuery(e.target.value); setLimit(20); }} />
        <div className="thin-scroll max-h-[24dvh] overflow-auto">
          {!candidates.length && <p>{tr("Ничего не найдено")}</p>}
          {candidates.slice(0, limit).map(b => <button key={b.id}
            className="flex w-full cursor-pointer items-center justify-between gap-2 border-t border-white/10 py-2 text-left hover:text-[#ebd4a1]"
            onClick={() => void run(() => linkFormat(primary.id, b.id))}>
            <span className="min-w-0 break-words">{b.title}
              <span className="block text-xs text-white/65">{[b.author, b.format?.toUpperCase(), formatBytes(b.size, language)].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="text-[#ebd4a1]">{tr("Добавить")}</span>
          </button>)}
          {candidates.length > limit && <button className="btn-ghost" onClick={() => setLimit(limit + 20)}>{tr("Показать ещё")}</button>}
        </div>
      </details>
      <button className="btn-gold flex w-full items-center justify-center gap-2" onClick={close}><Check size={16} />{tr("Готово")}</button>
    </fieldset>
  </Modal>;
}
