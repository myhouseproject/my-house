// Placeholder ('planned') – manifest, ports and a friendly planned editor; the real editor comes in R2.
import { definePlannedPlugin, output } from '../../sdk';

export default definePlannedPlugin({
  name: 'photos',
  title: { pl: 'Zdjęcia z budowy', en: 'Site photos' },
  description: { pl: "Zdjęcia z telefonu z datą, miejscem i pinezkami na rzucie – dokumentacja postępu prac.", en: "Phone photos with date, place and pins on the plan \u2013 progress documentation." },
  category: 'sources',
  icon: 'M4 8h4l2-3h4l2 3h4v11H4zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
  outputs: [
    output('photos', 'FileSet', { pl: 'Zdjęcia', en: 'Photos' }),
  ],
  capabilities: ['import'],
  coming: { pl: 'R2 – telefon i aparat', en: 'R2 – phone camera' },
});
