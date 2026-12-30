import type { Annotation, AnnotationData } from "../types";
import type { NoteVersion } from "./conflicts";
import { valid } from "./backup";

export interface Progress {
  lastPage: number;
  lastOpenedAt: string | null;
}
export type Reading = { progress: Progress; annotations: Annotation[] };
export const isHash = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

// Explicit wire format. Quotes and surrounding text extracted from the book stay on device.
export function syncMark(a: NoteVersion): NoteVersion {
  const { id, type, page, color, revision, createdAt, updatedAt, deletedAt } = a;
  const { x, y, width, points, rects, wordRange, text, label, style } = a.data;
  const data: AnnotationData = { x, y, width, points, rects, wordRange };
  if (type === "underline" && style === "wavy") data.style = style;
  if (type === "note") data.text = text;
  if (type === "bookmark") data.label = label;
  const mark = { id, type, page, color, revision, createdAt, updatedAt, deletedAt, data,
    ...(a.draft === true ? { draft: true } : {}) };
  if (!valid(mark, 2147483647) ||
      (revision != null && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(revision)))
    throw new Error("Invalid annotation");
  return mark;
}

export function projectProgress(value: Progress): Progress {
  const { lastPage, lastOpenedAt } = value;
  if (!Number.isInteger(lastPage) || lastPage < 1 || lastPage > 2147483647 ||
      (lastOpenedAt !== null && !Number.isFinite(Date.parse(lastOpenedAt)))) throw new Error("Invalid progress");
  return { lastPage, lastOpenedAt };
}
