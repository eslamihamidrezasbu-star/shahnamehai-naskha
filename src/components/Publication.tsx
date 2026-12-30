import type { BookDetails } from "@/lib/client/classification";
import { seriesLabel } from "@/lib/client/classification";
import { useLanguage } from "@/lib/client/i18n";

export default function Publication({ details }: { details: BookDetails & { coverJpeg?: string } }) {
  const { tr } = useLanguage();
  const info = details.publication;
  const lines = [
    [details.title, seriesLabel(details)].filter(Boolean).join(" · "),
    [info?.publisher, info?.published?.slice(0, 10), info?.language].filter(Boolean).join(" · "),
    info?.isbn && "ISBN " + info.isbn, info?.identifier, info?.custom,
    details.tags?.join(", "), info?.updated && tr("Обновлено") + " " + info.updated.slice(0, 10),
    info?.description?.replace(/<[^>]*>/g, " ").trim(),
  ].filter(Boolean);
  if (!info && !details.coverJpeg) return null;
  return <details className="my-1 text-sm break-words text-white/75">
    <summary className="cursor-pointer text-xs text-[#ebd4a1]">{tr("Сведения о книге")}</summary>
    <div className="thin-scroll mt-2 max-h-52 space-y-1 overflow-auto">
      {details.coverJpeg && <div className="float-left mr-3 h-32 w-24 bg-contain bg-top bg-no-repeat"
        style={{ backgroundImage: "url(" + details.coverJpeg + ")" }} />}
      {lines.map((line, i) => <p key={i}>{line}</p>)}
    </div>
  </details>;
}
