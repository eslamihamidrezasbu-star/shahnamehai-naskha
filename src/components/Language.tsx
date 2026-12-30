"use client";

import { useEffect } from "react";
import { ChevronDown, Globe2 } from "lucide-react";
import { isLanguage, languages, setLanguage, useLanguage } from "@/lib/client/i18n";

export function LanguageMetadata() {
  const { language, tr } = useLanguage();
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === "fa" ? "rtl" : "ltr";
  }, [language]);
  return (
    <>
      <title>{tr("Bookworm — 3D-читалка")}</title>
      <meta
        name="description"
        content={tr("Читайте PDF, EPUB, FB2, TXT и CBZ в 3D с закладками и заметками.")}
      />
    </>
  );
}

export function LanguageSwitch() {
  const { language, tr } = useLanguage();
  const label = tr("Язык интерфейса");
  return (
    <label
      title={label}
      className="language-switch relative inline-flex h-9 shrink-0 items-center gap-1 rounded-full border border-white/15 bg-black/25 px-2.5 text-xs font-semibold text-[#ebd4a1] hover:bg-white/10 focus-within:outline-2 focus-within:outline-amber-200"
    >
      <Globe2 size={15} aria-hidden className="hidden sm:block" />
      <span aria-hidden>{language === "fa" ? "پارسی" : language.toUpperCase()}</span>
      <ChevronDown size={14} aria-hidden />
      <select
        aria-label={label}
        value={language}
        className="absolute inset-0 h-full w-full cursor-pointer bg-[#241307] text-base text-[#ffe7bb] opacity-0"
        onChange={({ target }) => {
          if (isLanguage(target.value)) setLanguage(target.value);
        }}
      >
        {Object.entries(languages).map(([code, name]) => (
          <option key={code} value={code} lang={code}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
