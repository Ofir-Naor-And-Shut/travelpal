import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

// Keep controls at their natural size; surrounding rows use position layout.
export default function Reveal({ open, children, className }) {
  const reduced = useReducedMotion();
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div className={className}
          initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }} transition={{ duration: reduced ? 0 : .18 }}>
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
