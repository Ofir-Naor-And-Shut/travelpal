import { Bed, BookOpen, CalendarDays, Image, Map, MapPin, NotebookPen, Plane, Receipt, Ticket, TrainFront, UserRound } from 'lucide-react';
import { useI18n } from '../lib/i18n.js';
import { presets, sections } from '../lib/tripSections.js';

const icons = {
  photos: Image, map: Map, destinations: MapPin, itinerary: CalendarDays,
  reservations: Ticket, stays: Bed, transport: TrainFront, notes: NotebookPen,
  budget: Receipt, author: UserRound, flights: Plane,
};

export default function SectionPicker({ value, onChange, pdf = false }) {
  const { t } = useI18n();
  const options = pdf ? [...sections, 'author'] : sections;
  return (
    <fieldset className="min-w-0">
      <legend className="flex items-center gap-2 font-medium text-fg">
        <BookOpen size={17} /> {t(pdf ? 'sections.export' : 'sections.share')}
      </legend>
      <p className="mt-1 text-sm text-muted">{t('sections.always')}</p>
      <div className="my-4 flex flex-wrap gap-2">
        {Object.entries(presets).map(([key, ids]) => {
          const selected = ids.length === value.length && ids.every(id => value.includes(id));
          return (
            <button key={key} type="button" aria-pressed={selected} onClick={() => onChange(ids)}
              className={`rounded-full border px-3 py-2 text-sm font-medium ${selected ? 'is-selected border-accent' : 'border-line bg-surface text-muted hover:bg-raised'}`}>
              {t(`sections.${key}`)}
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-x-5">
        {options.map(id => {
          const Icon = icons[id];
          const checked = value.includes(id);
          return (
            <label key={id} className="flex min-h-12 cursor-pointer items-center gap-2 border-b border-line py-2 text-sm">
              <Icon size={17} aria-hidden className={checked ? 'text-accent' : 'text-muted'} />
              <span className="flex-1">{t(id === 'photos' && !pdf ? 'sections.publicPhotos' : `sections.${id}`)}</span>
              <input type="checkbox" checked={checked} className="size-5 shrink-0 accent-accent"
                onChange={() => onChange(checked ? value.filter(key => key !== id) : [...value, id])} />
            </label>
          );
        })}
      </div>
      <p role="status" className="mt-3 text-xs leading-relaxed text-muted">
        {!value.includes('budget') && t('sections.noCosts')}{' '}
        {value.includes('flights') && t('sections.flightDetails')}{' '}
        {value.includes('notes') && t('sections.notesIncluded')}{' '}
        {!pdf && t('sections.private')}
      </p>
    </fieldset>
  );
}
