// Render size presets – editor only, kept out of model.ts (boot chunk).

export const PRESETS: { id: string; label: { pl: string; en: string }; w: number; h: number }[] = [
  { id: 'hd', label: { pl: 'HD 1280×720', en: 'HD 1280×720' }, w: 1280, h: 720 },
  { id: 'fhd', label: { pl: 'Full HD 1920×1080', en: 'Full HD 1920×1080' }, w: 1920, h: 1080 },
  { id: 'qhd', label: { pl: '2560×1440', en: '2560×1440' }, w: 2560, h: 1440 },
  { id: '4k', label: { pl: '4K 3840×2160', en: '4K 3840×2160' }, w: 3840, h: 2160 },
  { id: 'phone', label: { pl: 'Telefon pion 1080×1920', en: 'Phone portrait 1080×1920' }, w: 1080, h: 1920 },
  { id: 'a4', label: { pl: 'Arkusz A4 poziomo 3508×2480', en: 'A4 landscape sheet 3508×2480' }, w: 3508, h: 2480 },
];
