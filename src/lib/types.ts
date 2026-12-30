export const MAX_FILE_SIZE = 300 * 1024 * 1024;

export interface Classification {
  collections?: string[];
  series?: string;
  seriesIndex?: number | null;
  genres?: string[];
  tags?: string[];
}

export interface BookMeta extends Classification {
  id: string;
  title: string;
  author: string;
  /** Older libraries and books on the main shelf have no assigned name. */
  shelf?: string;
  sha256?: string | null;
  archivedAt?: string | null;
  pageCount: number;
  size: number;
  chunkCount: number;
  color: string;
  lastPage: number;
  lastDevice: string;
  lastOpenedAt: string | null;
  createdAt: string;
}

export type AnnotationType = "highlight" | "underline" | "pen" | "pencil" | "note" | "bookmark";

export const ANNOTATION_TYPES: AnnotationType[] = [
  "highlight",
  "underline",
  "pen",
  "pencil",
  "note",
  "bookmark",
];

/** Все координаты нормированы к размеру страницы (0..1). */
export interface AnnotationData {
  rects?: [number, number, number, number][];
  points?: [number, number][];
  width?: number;
  x?: number;
  y?: number;
  text?: string;
  quote?: string;
  prefix?: string;
  suffix?: string;
  wordRange?: [number, number];
  label?: string;
  /** Underline drawn as a wavy line; absent = straight. */
  style?: "wavy";
}

export interface Annotation {
  id: string;
  page: number;
  type: AnnotationType;
  color: string;
  data: AnnotationData;
  revision?: string | null;
  updatedAt?: string;
  deletedAt?: string | null;
  createdAt: string;
}
