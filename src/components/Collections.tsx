"use client";

import { useEffect, useMemo, useState } from "react";
import { useLanguage } from "@/lib/client/i18n";
import { changeGroup, facets, fields, keyOf, labels, matches, volume, type Field, type Filters } from "@/lib/client/classification";
import { moveBooks } from "@/lib/client/shelves";
import { patchBook } from "@/lib/client/api";
import type { BookMeta } from "@/lib/types";
import Modal from "./Modal";
import { storageId } from "@/lib/client/storage";

export const readingStates = { unread: "Не начаты", reading: "В процессе", finished: "Прочитаны" };
type Rule = Filters & { name: string };

const names = { collections: "Коллекции", series: "Серии", genres: "Жанры", tags: "Теги" };
const byField = (books: BookMeta[], language: string) =>
  new Map(fields.map(f => [f, facets(books, f, language)]));

export function CollectionFilters({ books, library, current, apply, organize, manage }: {
  books: BookMeta[]; library: BookMeta[]; manage: () => void; current: Filters; apply: (filters: Filters) => void; organize: (ids: string[]) => void;
}) {
  const { tr, language } = useLanguage();
  const [filters, setFilters] = useState(current);
  const [rules, setRules] = useState<Rule[]>([]);
  const [key, setKey] = useState("");
  const [error, setError] = useState(false);
  const [editing, setEditing] = useState("");
  useEffect(() => {
    void storageId().then(scope => {
      const storageKey = "bookworm.smart.v1." + scope;
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
      if (!Array.isArray(saved) || saved.some(r => typeof r?.name !== "string" ||
          Object.values(r).some(v => typeof v !== "string"))) throw new Error();
      setRules(saved);
      setKey(storageKey);
    }).catch(() => setError(true));
  }, []);
  function persist(next: Rule[]) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setRules(next);
      setError(false);
      return true;
    } catch { setError(true); return false; }
  }
  const name = filters.name?.trim() ?? "";
  const taken = rules.some(r => r.name !== editing && r.name.toLowerCase() === name.toLowerCase());
  const options = useMemo(() => byField(books, language), [books, language]);
  const found = books.filter(b => matches(b, filters, ""));
  return <div className="space-y-3 text-sm">
    <div className="flex items-center justify-between gap-2">
      <strong className="text-[#ebd4a1]">{tr("Умные полки")}</strong>
      <button className="btn-ghost" onClick={manage}>{tr("Дубликаты")}</button>
    </div>
    {rules.map(rule => <div key={rule.name} className="flex items-center gap-2 border-b border-white/10 pb-2">
      <button className="min-w-0 flex-1 cursor-pointer truncate text-left" onClick={() => apply(rule)}>
        {rule.name} · {library.filter(b => matches(b, rule, "")).length}
      </button>
      <button className="cursor-pointer text-[#ebd4a1]" onClick={() => { setEditing(rule.name); setFilters(rule); }}>
        {tr("Изменить")}</button>
      <button className="cursor-pointer text-white/65" onClick={() => {
        if (confirm(tr("Удалить") + " · " + rule.name + "?") && persist(rules.filter(r => r !== rule))) {
          if (editing === rule.name) { setEditing(""); setFilters({}); }
          if (current.name === rule.name) apply({});
        }
      }}>{tr("Удалить")}</button>
    </div>)}
    {fields.map(f => <label key={f} className="block">
      <span className="mb-1 block text-[#ebd4a1]">{tr(names[f])}</span>
      <select className="field" aria-label={tr(names[f])} value={filters[f] ?? ""} onChange={e => setFilters({ ...filters, [f]: e.target.value })}>
        <option value="">{tr("Все")}</option>
        {filters[f] && !options.get(f)!.some(v => v.name === filters[f]) && <option>{filters[f]}</option>}
        {options.get(f)!.map(({ name, count }) => <option key={name} value={name}>{name} · {count}</option>)}
      </select>
    </label>)}
    <div className="grid grid-cols-2 gap-2">
      <label className="text-[#ebd4a1]">{tr("Чтение")}
        <select className="field mt-1 text-white" value={filters.reading ?? ""}
          onChange={e => setFilters({ ...filters, reading: e.target.value as Filters["reading"] })}>
          <option value="">{tr("Все")}</option>
          {Object.entries(readingStates).map(([k, label]) => <option key={k} value={k}>{tr(label)}</option>)}
        </select>
      </label>
      <label className="text-[#ebd4a1]">{tr("Добавлены за дни")}
        <input className="field mt-1 text-white" type="number" min="1" max="36500" placeholder={tr("Все")}
          value={filters.days ?? ""} onChange={e => setFilters({ ...filters, days: e.target.value ? String(Math.max(1, Math.min(36500, Math.trunc(Number(e.target.value))))) : "" })} />
      </label>
    </div>
    <div className="flex gap-2">
      <input className="field min-w-0" maxLength={80} placeholder={tr("Название умной полки")}
        value={filters.name ?? ""} onChange={e => setFilters({ ...filters, name: e.target.value })} />
      <button className="btn-ghost disabled:opacity-40" disabled={!key || !name || taken} onClick={() => {
        const rule = { ...filters, name };
        if (persist(editing ? rules.map(r => r.name === editing ? rule : r) : [...rules, rule])) apply(rule);
      }}>{tr("Сохранить")}</button>
    </div>
    {error && <p role="alert">{tr("Не удалось сохранить. Повторите попытку.")}</p>}
    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
      <button className="btn-ghost" onClick={() => apply({})}>{tr("Сбросить")}</button>
      <button className="btn-gold" onClick={() => apply({ ...filters, name: "" })}>{tr("Показать книги")} · {found.length}</button>
    </div>
    <button disabled={!found.length} className="w-full cursor-pointer py-1 text-center text-[#ebd4a1] disabled:opacity-50"
      onClick={() => organize(found.map(b => b.id))}>{tr("Изменить группу книг")} · {found.length}</button>
    <p className="text-xs text-white/65">{tr("Создавайте коллекции и теги при редактировании книги или группы книг.")}</p>
  </div>;
}

export function editDetails(form: FormData) {
  const value = (f: string) => String(form.get(f) ?? "").trim();
  const series = value("series");
  return { series, seriesIndex: series ? volume(value("seriesIndex")) : null,
    collections: labels([value("collections")]), genres: labels([value("genres")]), tags: labels([value("tags")]) };
}

export function EditClassification({ book, books }: { book: BookMeta; books: BookMeta[] }) {
  const { tr, language } = useLanguage();
  const options = useMemo(() => byField(books, language), [books, language]);
  return <div className="space-y-2 text-sm">
    {fields.map(f => <div className="flex items-end gap-2" key={f}>
      <label className="min-w-0 flex-1 text-[#ebd4a1]">{tr(f === "series" ? "Серия" : names[f])}
        <input className="field mt-1 text-white" name={f} list={f + "-options"}
          defaultValue={f === "series" ? book.series : book[f]?.join(", ")} />
        <datalist id={f + "-options"}>{options.get(f)!.map(v => <option key={v.name}>{v.name}</option>)}</datalist>
      </label>
      {f === "series" && <label className="w-24 text-[#ebd4a1]">{tr("Номер")}
        <input className="field mt-1 text-white" name="seriesIndex" type="number" step="any" defaultValue={book.seriesIndex ?? ""} />
      </label>}
    </div>)}
    <p className="text-xs text-white/65">{tr("Коллекции, жанры и теги разделяйте запятыми.")}</p>
  </div>;
}

export function BulkClassification({ ids, books, close, refresh }: {
  ids: string[]; books: BookMeta[]; close: (done: boolean) => void; refresh: () => Promise<void>;
}) {
  const { tr, language } = useLanguage();
  const [field, setField] = useState<Field>("collections");
  const [remove, setRemove] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string[]>();
  const options = useMemo(() => facets(books, field, language), [books, field, language]);
  const name = options.find(v => keyOf(v.name) === keyOf(value))?.name ?? value.trim();
  async function save() {
    setBusy(true);
    const byId = new Map(books.map(b => [b.id, b]));
    const errors = await moveBooks(failed ?? ids, async id => {
      const book = byId.get(id);
      if (book) await patchBook(id, { ...changeGroup(book, field, name, remove) });
    });
    await refresh();
    setBusy(false);
    if (errors.length) setFailed(errors);
    else close(true);
  }
  return <Modal title={tr("Изменить группу книг")} onClose={() => { if (!busy) close(false); }}>
    <form onSubmit={e => { e.preventDefault(); void save(); }}>
      <fieldset className="space-y-3 text-sm" disabled={busy}>
        <p className="text-[#ebd4a1]">{tr("Выбрано книг: {0}", (failed ?? ids).length)}</p>
        <select className="field" aria-label={tr("Категория")} value={field}
          onChange={e => { setField(e.target.value as Field); setValue(""); }}>
          {fields.map(f => <option key={f} value={f}>{tr(names[f])}</option>)}
        </select>
        <select className="field" aria-label={tr("Действие")} value={remove ? "remove" : "add"}
          onChange={e => setRemove(e.target.value === "remove")}>
          <option value="add">{tr(field === "series" ? "Заменить серию" : "Добавить")}</option>
          <option value="remove">{tr("Убрать")}</option>
        </select>
        <input className="field" list="groups" placeholder={tr("Название")} required value={value}
          pattern={field === "series" ? undefined : "[^,;]+"} onChange={e => setValue(e.target.value)} />
        <datalist id="groups">{options.map(v => <option key={v.name}>{v.name}</option>)}</datalist>
        {failed && <p role="alert" className="text-red-200">{tr("Не удалось сохранить. Повторите попытку.")}</p>}
        <button className="btn-gold w-full disabled:opacity-50" disabled={!name}>{tr("Сохранить")}</button>
      </fieldset>
    </form>
  </Modal>;
}
