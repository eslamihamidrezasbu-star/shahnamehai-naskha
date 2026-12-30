// Strength of the page arch and of the lengthwise bow, from the Page curl setting (1 = original, 0 = flat).
// The gutter fold and the cover hinge stay unchanged, so the covers do not move.
let curl = 1;
export function setPageCurl(k: number) {
  const next = Number.isFinite(k) ? Math.max(0, Math.min(1, k)) : 1;
  if (next === curl) return false;
  curl = next;
  return true;
}

// Размеры в долях ширины листа. При раскрытии сгиб смещается к тонкой стопке.
export function gutterX(left: number, right: number, open: number) {
  return (left - right) * 0.32 * open;
}

// Часть ширины уходит на дугу у корешка. В закрытой книге обрезы совпадают.
export function pageSpan(s: number, thickness: number, open: number) {
  return s * (1 - 0.026 * open) - open * 0.23 * thickness * (1 - Math.exp(-10 * s));
}

export function pageHeight(s: number, thickness: number, v: number, open: number) {
  if (!thickness) return 0;
  const crest = s * Math.exp(-4.1 * s);
  const gutter = -thickness * Math.exp(-11 * s);
  const corner = (2 * v) ** 6;
  const ripple = 0.002 * Math.sin(14 * v + thickness * 44) + 0.001 * Math.sin(33 * v + 6 * s);
  const looseEdge = s ** 5 * (ripple + 0.006 * corner + 0.002);
  const arch = curl * (1 - Math.exp(-thickness * 32)) * ((0.84 - 2.2 * thickness) * crest + looseEdge);
  return thickness + open * (gutter + arch);
}

// Небольшой продольный изгиб у шитья виден на обоих торцах блока.
export function pageBow(s: number, open: number, thickness: number) {
  const bow = 0.018 * (1 - Math.exp(-14 * s)) + 0.059 * s * Math.exp(-4 * s) - 0.01 * s;
  return curl * open * (1 - Math.exp(-thickness * 32)) * bow;
}

// Координата шарнира на нижней крышке и в системе повёрнутой верхней крышки.
export function hinge(left: number, right: number, open: number) {
  const x = gutterX(left, right, open);
  return { x, front: pageHeight(0, left, 0, open), back: pageHeight(0, right, 0, open) };
}

// Смещение захвата пропорционально пройденному пути. У края лист идёт по дуге.
export function dragTurn(start: number, distance: number, reach: number) {
  const x = Math.cos(start * Math.PI) - distance / Math.max(0.56, reach);
  return Math.acos(Math.min(1, Math.max(-1, x))) / Math.PI;
}

// В быстром переходе показываем внешние стороны каждой пачки листов.
export function turnBatches(from: number, target: number) {
  const distance = Math.abs(target - from);
  const count = Math.min(distance, 6);
  const dir = Math.sign(target - from);
  const boundary = (i: number) => from + dir * Math.floor(i * distance / count);
  return Array.from({ length: count }, (_, i) => {
    const start = boundary(i), end = boundary(i + 1);
    return {
      frontPage: Math.min(start, end) * 2 + 1,
      backPage: Math.max(start, end) * 2,
      leaves: Math.abs(end - start),
    };
  });
}

// У листа две стороны. Последняя нечётная страница остаётся на правом листе.
export function pageStacks(
  pages: number,
  spread: number,
  turning: readonly { dir: 1 | -1; t: number; leaves: number }[] = [],
  preview?: 1 | -1,
) {
  const total = Math.ceil(pages / 2);
  let left = spread - (preview === -1 ? 1 : 0);
  // Номер разворота уже целевой. Каждый лист в воздухе вычитаем из
  // принимающей стопки. При дальнем переходе остальные переносим постепенно.
  for (const sheet of turning) {
    const transferred = Math.round(sheet.t * (sheet.leaves - 1));
    left += transferred - (sheet.dir === 1 ? sheet.leaves : 0);
  }
  const right = total - left - turning.length - (preview ? 1 : 0);
  const caliper = Math.min(0.0011, 0.18 / Math.max(1, total));
  return { left, right, thL: left * caliper, thR: right * caliper };
}
