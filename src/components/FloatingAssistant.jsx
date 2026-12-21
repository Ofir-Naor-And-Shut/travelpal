import { useEffect, useRef } from 'react';
import { motion, useDragControls, useMotionValue, useReducedMotion } from 'framer-motion';
import { GripHorizontal, Minus } from 'lucide-react';
import { useI18n } from '../lib/i18n.js';
import Pip from './Pip.jsx';

// The same chat floats over the map on desktop and gets its own space above
// the phone dock, leaving the trip scrollable even while reviewing changes.
export default function FloatingAssistant({ busy, onClose, children }) {
  const { t, rtl } = useI18n();
  const bounds = useRef(null);
  const panel = useRef(null);
  const controls = useDragControls();
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const reduce = useReducedMotion();

  useEffect(() => {
    const reset = () => { x.set(0); y.set(0); };
    reset();
    window.addEventListener('resize', reset);
    return () => window.removeEventListener('resize', reset);
  }, [rtl, x, y]);

  useEffect(() => {
    const node = panel.current;
    // Don't summon the phone keyboard until the traveller taps the input.
    const input = window.matchMedia('(min-width: 64rem)').matches && node.querySelector('input:enabled');
    (input || node).focus({ preventScroll: true });
  }, []);

  function minimize() {
    onClose();
    requestAnimationFrame(() => document.querySelector('[data-assistant-launcher]')?.focus({ preventScroll: true }));
  }

  function move(event) {
    const step = event.shiftKey ? 96 : 24;
    const delta = { ArrowUp: [0, -step], ArrowDown: [0, step], ArrowLeft: [-step, 0], ArrowRight: [step, 0] }[event.key];
    if (!delta) return;
    event.preventDefault();
    const area = bounds.current.getBoundingClientRect();
    const box = panel.current.getBoundingClientRect();
    x.set(x.get() + Math.min(area.right - box.right, Math.max(area.left - box.left, delta[0])));
    y.set(y.get() + Math.min(area.bottom - box.bottom, Math.max(area.top - box.top, delta[1])));
  }

  return (
    <div ref={bounds} className="pointer-events-none relative z-20 mx-2 mb-2 shrink-0 lg:fixed lg:inset-4 lg:z-[850] lg:m-0">
      <motion.section ref={panel} role="dialog" aria-label={t('agent.title')} tabIndex={-1}
        onKeyDown={event => { if (event.key === 'Escape') minimize(); }}
        drag dragControls={controls} dragListener={false} dragConstraints={bounds}
        dragMomentum={false} dragElastic={0} style={{ x, y }}
        initial={reduce ? false : { opacity: 0, scale: .98 }} animate={{ opacity: 1, scale: 1 }}
        className="pointer-events-auto mx-auto flex max-h-[40dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-line-strong bg-surface text-fg shadow-lg lg:absolute lg:bottom-2 lg:end-16 lg:max-h-full lg:w-96">
        <div data-tour="pip" className="flex shrink-0 items-center gap-2 border-b border-line bg-accent-soft px-3 py-1.5 lg:py-2">
          <div className="flex min-w-0 flex-1 items-center gap-3 lg:cursor-grab lg:touch-none lg:select-none lg:active:cursor-grabbing"
            onPointerDown={event => { if (window.matchMedia('(min-width: 64rem)').matches) controls.start(event); }}>
            <Pip busy={busy} />
            <div className="min-w-0">
              <h2 className="display text-xl font-medium leading-tight">{t('agent.name')}</h2>
              <p className="truncate text-xs text-muted">{t('agent.button')}</p>
            </div>
            <button type="button" className="icon-btn ms-auto hidden cursor-grab! lg:grid"
              title={t('agent.move')} aria-label={t('agent.move')} onKeyDown={move}
              onClick={() => { x.set(0); y.set(0); }}>
              <GripHorizontal size={18} />
            </button>
          </div>
          <button type="button" className="icon-btn" title={t('agent.minimize')} aria-label={t('agent.minimize')} onClick={minimize}>
            <Minus size={19} />
          </button>
        </div>
        {children}
      </motion.section>
    </div>
  );
}
