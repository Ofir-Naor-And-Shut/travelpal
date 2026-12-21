import { useEffect, useRef, useState } from "react";
import { motion } from 'framer-motion';
import {
  Check,
  CloudOff,
  Download,
  FileDown,
  LayoutGrid,
  LogOut,
  Share2,
  Sparkles,
} from "lucide-react";
import {
  checkTripDownloaded,
  downloadTripOffline,
  useCloudMode,
  useTripRole,
} from "../lib/store.js";
import { sessionEmail, signOut, useSession } from "../lib/auth.js";
import { clearAccountDownloads } from '../lib/offlineCache.js';
import ExportModal from './ExportModal.jsx';
import ConfirmSheet from './ConfirmSheet.jsx';
import { useClampToViewport } from "../lib/useClampToViewport.js";
import ShareModal from "./ShareModal.jsx";
import { useI18n } from "../lib/i18n.js";

/**
 * The header's four-blocks button, opened out into a collapsible menu.
 *
 * It gathers what used to be a row of separate header buttons — back to all
 * trips, export, download, sign out — behind one toggle, so the header stays
 * uncluttered (and doesn't overflow on a phone). Section navigation itself
 * lives in the bottom nav now, so this menu doesn't duplicate it. Mirrors the
 * click-away + Escape dismissal of AppControls, and uses logical
 * properties so it anchors to the inline-start edge in both languages.
 */
export default function TripMenu({ trip, onBackToTrips, onOpenAssistant }) {
  const { t } = useI18n();
  const { session } = useSession();
  const email = sessionEmail(session);
  const cloudMode = useCloudMode();
  const role = useTripRole(trip.id);

  const [open, setOpen] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [cacheStatus, setCacheStatus] = useState('');
  const [clearing, setClearing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [sharing, setSharing] = useState(false);
  const boxRef = useRef(null);
  const menuRef = useRef(null);
  const shift = useClampToViewport(open, menuRef);

  useEffect(() => {
    if (!open) return undefined;
    const onAway = (e) => {
      if (!boxRef.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onAway);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onAway);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!cloudMode) return undefined;
    let cancelled = false;
    checkTripDownloaded(trip.id).then((v) => {
      if (!cancelled) setDownloaded(v);
    });
    return () => {
      cancelled = true;
    };
  }, [cloudMode, trip.id, session?.user.id]);

  const handleDownload = async () => {
    setCacheStatus('');
    try {
      await downloadTripOffline(trip.id);
      setDownloaded(true);
    } catch {
      setCacheStatus('offline.failed');
    }
  };

  async function clearDownloads() {
    try {
      await clearAccountDownloads(session.user.id);
      setDownloaded(false);
      setCacheStatus('offline.cleared');
    } catch {
      setCacheStatus('offline.failed');
    }
  }

  const itemClass =
    "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-sm transition-colors " +
    "text-muted hover:bg-raised hover:text-fg disabled:opacity-60";

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={t("header.menu")}
        className="btn-ghost h-9 !px-2.5 !py-0 text-xs lg:h-8"
      >
        <LayoutGrid size={14} />
        <span className="hidden lg:inline">{t("header.menu")}</span>
      </button>

      {open && (
        <motion.div initial={{opacity:0}} animate={{opacity:1}}
          ref={menuRef}
          role="menu"
          aria-label={t("header.menu")}
          style={{ transform: `translate(${shift.x}px, ${shift.y}px)` }}
          className="popover absolute start-0 top-full z-50 mt-2 min-w-60 p-2"
        >
          {onBackToTrips && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onBackToTrips();
              }}
              className={itemClass}
            >
              <LayoutGrid size={16} className="shrink-0" />
              {t("header.allTrips")}
            </button>
          )}

          {session && cloudMode && onOpenAssistant && (
            <button type="button" role="menuitem" className={itemClass}
              onClick={() => {
                setOpen(false);
                onOpenAssistant();
              }}>
              <Sparkles size={16} /> {t("agent.title")}
            </button>
          )}

          {/* Sharing needs an account (to attribute the invite/link) and is
              owner-only — a collaborator can edit content but not manage who
              else can. */}
          {cloudMode && role === "owner" && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                setSharing(true);
              }}
              className={itemClass}
            >
              <Share2 size={16} className="shrink-0" />
              {t("nav.share")}
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={() => { setOpen(false); setExporting(true); }}
            className={itemClass}
          >
            <FileDown size={16} className="shrink-0" />
            {t("header.exportPdf")}
          </button>

          {cloudMode && (
            <button
              type="button"
              role="menuitem"
              onClick={handleDownload}
              className={itemClass}
            >
              {downloaded ? (
                <Check size={16} className="shrink-0 text-positive" />
              ) : (
                <Download size={16} className="shrink-0" />
              )}
              {t(downloaded ? "offline.downloaded" : "offline.download")}
            </button>
          )}

          {session && cloudMode && <>
            <button type="button" role="menuitem" onClick={() => setClearing(true)} className={`${itemClass} min-h-11`}>
              <CloudOff size={16} className="shrink-0" />{t('offline.clear')}
            </button>
            {cacheStatus && <p role="status" className="px-3 text-xs text-muted">{t(cacheStatus)}</p>}
          </>}

          {/* Only signed-in users have a session to end; local-only users sign
              in from the picker instead. */}
          {email && (
            <>
              <div className="-mx-1 my-1 border-t border-line" />
              <p className="px-3 pb-1 pt-2 text-xs text-subtle">
                {t("account.label")}
              </p>
              <p className="truncate px-3 pb-2 text-sm text-fg">{email}</p>
              <button
                type="button"
                role="menuitem"
                onClick={signOut}
                className={itemClass}
              >
                <LogOut size={16} className="shrink-0" />
                {t("picker.signOut")}
              </button>
            </>
          )}
        </motion.div>
      )}

      {clearing && session && <ConfirmSheet title={t('offline.clear')} message={t('offline.clearConfirm')}
        onClose={() => setClearing(false)} onConfirm={clearDownloads} />}
      {exporting && <ExportModal key={trip.id} trip={trip} onClose={() => setExporting(false)} />}
      {sharing && <ShareModal key={trip.id} trip={trip} onClose={() => setSharing(false)} />}
    </div>
  );
}
