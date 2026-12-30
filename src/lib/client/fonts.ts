/** بارگذاری پیشاپیش فونت فارسی (Peyda / Vazirmatn) برای بافت‌های سه‌بعدی جلد و برگ‌ها */
export function ensureFonts() {
  const sample = "ابپتثجچحخدذرزژسشصضطظعغفقکگلمنوهی ۱۲۳";
  const faces = [
    "400 20px 'Peyda'",
    "700 20px 'Peyda'",
    "400 20px 'Vazirmatn'",
    "700 20px 'Vazirmatn'",
  ];
  return Promise.race([
    Promise.all(faces.map((f) => document.fonts.load(f, sample))).catch(() => []),
    new Promise((r) => setTimeout(r, 2500)),
  ]);
}
