import { useEffect, useRef, useState } from "react";
import { useLanguage } from "@/lib/client/i18n";
import { fieldNames, readEdition, searchEditions, value, writeChange, type Edition, type Values } from "@/lib/client/catalog";
import type { BookMeta, CatalogField } from "@/lib/types";
import Modal from "./Modal";

function preview(key: CatalogField, text: string) {
  if (!text) return "—";
  if (key === "coverJpeg") return <span className="block h-28 bg-contain bg-left bg-no-repeat"
    style={{ backgroundImage: "url(" + text + ")" }} />;
  return text;
}

export default function Metadata({ book, refresh, close }: {
  book: BookMeta; refresh: () => Promise<void>; close: () => void;
}) {
  const { tr, language } = useLanguage();
  const [query, setQuery] = useState(book.publication?.isbn || [book.title, book.author].join(" ").trim());
  const [results, setResults] = useState<Edition[]>();
  const [selected, setSelected] = useState<Edition>();
  const [data, setData] = useState<Values>({});
  const [checked, setChecked] = useState<CatalogField[]>([]);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const keys = (Object.keys(fieldNames) as CatalogField[]).filter(k => data[k] && data[k] !== value(book, k));
  async function load(entry?: Edition) {
    const controller = pending.current = new AbortController();
    setBusy(true);
    setError("");
    setSelected(undefined);
    try {
      if (!entry) {
        setResults(undefined);
        setResults(await searchEditions(query.trim(), controller.signal));
      } else {
        const found = await readEdition(entry, controller.signal);
        setData(found);
        setChecked((Object.keys(found) as CatalogField[]).filter(k => found[k] && !value(book, k)));
        setSelected(entry);
      }
    } catch { if (!controller.signal.aborted) setError(tr("Не удалось получить сведения из Open Library.")); }
    finally { setBusy(false); }
  }
  async function save(undo = false) {
    setSaving(true);
    setError("");
    try {
      if (undo) await writeChange(book.id, book.catalogHistory![0], true);
      else if (selected) await writeChange(book.id, {
        date: new Date().toISOString(), source: selected.path,
        fields: keys.filter(k => checked.includes(k)).map(key => ({ key, before: value(book, key), after: data[key]! })),
      });
      await refresh();
      close();
    } catch { setError(tr("Не удалось сохранить. Повторите попытку.")); }
    finally { setSaving(false); }
  }
  return <Modal title={tr("Заполнить метаданные")} onClose={() => { if (!saving) close(); }}>
    <fieldset disabled={busy || saving} className="min-w-0 space-y-3 text-sm">
      <p className="text-white/70">{tr("Поиск отправит запрос в Open Library. Выберите издание и проверьте поля.")}</p>
      <p className="break-words text-xs">{tr("Open Library получит запрос «{0}», ваш IP и адрес сайта.", query.trim())}</p>
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); void load(); }}>
        <input className="field min-w-0" aria-label={tr("Поиск")} value={query} maxLength={320}
          onChange={e => setQuery(e.target.value)} />
        <button className="btn-gold" disabled={!query.trim()}>{tr("Поиск")}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">{tr("Подключение…")}</p>}
      {!results?.length && results && <p>{tr("Ничего не найдено")}</p>}
      {results?.map(entry => <button key={entry.path} className="block w-full cursor-pointer border-t border-white/10 py-1 text-left break-words aria-pressed:text-[#ebd4a1]"
        aria-pressed={selected === entry} onClick={() => load(entry)}>{entry.title} · {entry.author}
        <span className="block text-xs text-white/60">{entry.path.split("/").pop()}</span>
      </button>)}
      {selected && <>
        <a href={"https://openlibrary.org" + selected.path} target="_blank" rel="noreferrer" className="text-[#ebd4a1] underline">Open Library ↗</a>
        {!keys.length && <p>{tr("Нет изменений")}</p>}
        {keys.map(key => <label key={key} className="block cursor-pointer space-y-1 border-t border-white/10 pt-2">
          <span className="flex items-center gap-2 text-[#ebd4a1]">
            <input type="checkbox" checked={checked.includes(key)} onChange={e => setChecked(e.target.checked ?
              [...checked, key] : checked.filter(k => k !== key))} />{tr(fieldNames[key])}
          </span>
          <span className="grid grid-cols-[1fr_auto_1fr] gap-2 break-words">
            <span className="min-w-0 text-white/60">{preview(key, value(book, key))}</span>→
            <span className="min-w-0">{preview(key, data[key]!)}</span>
          </span>
        </label>)}
        <button className="btn-gold w-full disabled:opacity-40" disabled={!keys.some(k => checked.includes(k))}
          onClick={() => save()}>{tr("Сохранить")} · {checked.length}</button>
      </>}
      {book.catalogHistory?.map((change, i) => <div key={change.date} className="border-t border-white/10 pt-2">
        <details>
          <summary className="cursor-pointer">Open Library · {new Date(change.date).toLocaleString(language)}</summary>
          <a className="text-[#ebd4a1]" target="_blank" rel="noreferrer" href={"https://openlibrary.org" + change.source}>{change.source} ↗</a>
          {change.fields.map(f => <p key={f.key} className="break-words">{tr(fieldNames[f.key])} · {preview(f.key, f.before)} → {preview(f.key, f.after)}</p>)}
        </details>
        {!i && <button className="btn-ghost mt-1" onClick={() => save(true)}>{tr("Отменить")}</button>}
      </div>)}
    </fieldset>
  </Modal>;
}
