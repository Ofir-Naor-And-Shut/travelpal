import { motion, useReducedMotion } from 'framer-motion';

// Pip, a little travelling swallow with flight goggles and a silk scarf.
export default function Pip({ size = 44, busy = false }) {
  const reduced = useReducedMotion();
  return (
    <motion.svg aria-hidden="true" viewBox="0 0 80 80" width={size} height={size}
      className="shrink-0" fill="none" strokeLinejoin="round" strokeLinecap="round"
      animate={{ rotate: busy && !reduced ? -10 : 0 }}>
      <circle cx="40" cy="40" r="39" fill="var(--pip-sky)" />
      <path d="M20 73Q23 51 40 51T60 73Q40 85 20 73" fill="var(--pip-ink)" />
      <path d="M29 77Q31 61 40 61T51 77Q40 80 29 77" fill="var(--pip-down)" />
      <path d="M31 57Q17 54 8 63L17 64L14 72Q27 69 33 61" fill="var(--pip-scarf)" />
      <path d="M22 52Q40 46 58 52L59 61Q40 71 21 61Z" fill="var(--pip-scarf)" />
      <path d="M36 15Q27 9 31 6Q38 5 41 14Q45 6 51 9L45 17" fill="var(--pip-ink)" />
      <path d="M12 41C12 20 25 13 40 13S68 20 68 41C68 54 56 61 40 61S12 54 12 41" fill="var(--pip-ink)" />
      <path d="M40 39C31 28 17 33 17 45C17 55 30 61 40 61S63 55 63 45C63 33 49 28 40 39" fill="var(--pip-down)" />
      <path d="M12 30L68 30" stroke="var(--pip-gold)" strokeWidth="5" />
      {[28,52].map(x => (
        <g key={x}>
          <circle cx={x} cy="26" r="10" fill="var(--pip-ink)" stroke="var(--pip-gold)" strokeWidth="3" />
          <path d={`M${x-5} 26q1-5 6-5`} stroke="var(--pip-sky)" strokeWidth="2.5" />
          <ellipse cx={x} cy="44" rx="3.4" ry="4.5" fill="var(--pip-ink)" />
          <circle cx={x+1} cy="42.5" r="1.2" fill="var(--pip-down)" />
        </g>
      ))}
      <path d="M33 49Q40 42 47 49L40 55Z" fill="var(--pip-gold)" />
    </motion.svg>
  );
}
