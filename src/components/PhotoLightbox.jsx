import { X } from 'lucide-react';
import { closeLightbox, useLightbox } from '../lib/lightbox.js';
import { useI18n } from '../lib/i18n.js';
import Sheet from './Sheet.jsx';

export default function PhotoLightbox() {
  const url = useLightbox();
  const { t } = useI18n();
  if (!url) return null;
  return (
    <Sheet lightbox label={t('photo.preview')} onClose={closeLightbox}>
      {close => <>
        <button type="button" onClick={close} aria-label={t('photo.close')}
          className="absolute end-3 top-3 grid size-11 place-items-center rounded-full bg-surface text-fg shadow-md hover:bg-raised">
          <X size={18} />
        </button>
        <img src={url} alt="" className="max-h-[90dvh] max-w-[94vw] rounded-xl object-contain shadow-lg" />
      </>}
    </Sheet>
  );
}
