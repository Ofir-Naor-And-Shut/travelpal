import { motion, useReducedMotion } from 'framer-motion';

export default function ProgressRing({
  value,
  total,
  size = 52,
  stroke = 4,
  over = false,
  label,
}) {
  const radius = (size - stroke) / 2;
  const reduced = useReducedMotion();
  const circumference = 2 * Math.PI * radius;
  const ratio = total > 0 ? Math.min(1, value / total) : 0;
  // Small rings (the mobile budget widget) are too small to hold "12/12" at a
  // readable size, so they drop the inner count and the caller shows it beside.
  const showCount = size >= 40;

  return (
    <div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      role="img"
      aria-label={label ?? `${value}/${total}`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          className="stroke-line"
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          initial={{strokeDashoffset: circumference}}
          animate={{strokeDashoffset: circumference * (1 - ratio)}}
          transition={{duration: reduced ? 0 : .32}}
          strokeDasharray={circumference}
          className={over ? "stroke-subtle" : "stroke-accent"}
        />
      </svg>
      {showCount && (
        <span className="tabular absolute inset-0 grid place-items-center whitespace-nowrap text-2xs font-medium leading-none text-fg">
          {value}/{total}
        </span>
      )}
    </div>
  );
}
