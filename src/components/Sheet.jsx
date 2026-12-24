import { useLayoutEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

// Native modality keeps focus inside the topmost sheet, including nested previews.
export default function Sheet({ label, onClose, children, wide, lightbox, centered, blockDismiss }) {
  const dialog = useRef(null);
  const [closing, setClosing] = useState(false);
  const reduced = useReducedMotion();
  const close = () => { if (!blockDismiss) setClosing(true); };
  useLayoutEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);

  return (
    <motion.dialog ref={dialog} aria-modal="true" aria-label={label}
      className={`m-auto overflow-visible bg-transparent text-fg ${centered
        ? 'w-[calc(100%-2rem)] max-w-3xl max-h-[calc(100dvh-2rem)] backdrop:backdrop-blur-none'
        : `max-h-[92dvh] max-w-full ${lightbox ? 'w-fit' : 'mt-auto mb-0 w-full lg:my-auto'} ${wide ? 'lg:max-w-3xl' : 'lg:max-w-lg'}`}`}
      onCancel={event => {
        // React propagates a nested preview's cancel to its parent sheet.
        event.stopPropagation();
        event.preventDefault();
        close();
      }}
      onClick={event => { if (event.target === dialog.current) close(); }}
      initial={centered ? false : {opacity:0,y:16}} animate={closing ? {opacity:0,y:centered ? 0 : 10} : {opacity:1,y:0}}
      transition={{ duration: reduced ? 0 : closing ? .15 : .22 }}
      onAnimationComplete={() => { if (closing && !blockDismiss) onClose(); }}>
      <div className={lightbox ? 'relative' : centered
        ? 'relative flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden rounded-card bg-surface'
        : 'sheet relative flex max-h-[92dvh] flex-col overflow-hidden p-0!'}>
        {children(close)}
      </div>
    </motion.dialog>
  );
}
