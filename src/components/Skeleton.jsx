import { motion, useReducedMotion } from 'framer-motion';

export default function Skeleton({ className = 'size-4' }) {
  const reduced = useReducedMotion();
  return (
    <motion.span aria-hidden className={`inline-block shrink-0 rounded-md bg-current ${className}`}
      animate={{ opacity: reduced ? .2 : [.12, .3, .12] }}
      transition={{ duration: 1.2, repeat: reduced ? 0 : Infinity }} />
  );
}
