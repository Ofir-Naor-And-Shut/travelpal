import {
  Compass,
  FolderOpen,
  MapPinned,
  CalendarDays,
  Wallet,
} from "lucide-react";
import { useI18n } from "../lib/i18n.js";
import { motion } from 'framer-motion';

const VIEWS = [
  { id: "plan", key: "nav.plan", icon: MapPinned },
  { id: "view", key: "nav.view", icon: CalendarDays },
  { id: "details", key: "nav.details", icon: FolderOpen },
  { id: "budget", key: "nav.budget", icon: Wallet },
  { id: "discover", key: "nav.discover", icon: Compass },
];

export default function TabNav({ active, onChange, children }) {
  const { t } = useI18n();

  return (
    <nav
      aria-label={t("nav.main")}
      className="@container z-30 order-last mx-2 mb-[max(.5rem,env(safe-area-inset-bottom))] flex shrink-0 items-center justify-around gap-0.5 overflow-x-auto rounded-full border border-line bg-surface/95 p-1.5 shadow-md backdrop-blur-md lg:order-none lg:m-0 lg:justify-start lg:gap-1 lg:rounded-none lg:border-x-0 lg:border-t-0 lg:bg-surface lg:px-5 lg:shadow-none"
    >
      {VIEWS.map(({ id, key, icon: Icon }) => {
        const isActive = active === id;
        const label = t(key);

        return (
          <button
            key={id}
            type="button"
            data-tour={`tab-${id}`}
            onClick={() => onChange(id)}
            aria-current={isActive ? "page" : undefined}
            title={label}
            aria-label={label}
            className={`relative isolate flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-2 text-xs font-semibold lg:h-10 lg:px-3 lg:text-sm ${isActive ? 'text-on-accent' : 'text-muted hover:bg-raised'}`}
          >
            {isActive && <motion.span layoutId="navigation" className="pointer-events-none absolute inset-0 -z-10 rounded-full bg-accent" />}
            <Icon size={18} />
            <span className={isActive ? "inline" : "hidden @[540px]:inline"}>
              {label}
            </span>
          </button>
        );
      })}
      {children}
    </nav>
  );
}
