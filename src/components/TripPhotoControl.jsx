import { useEffect, useRef, useState } from "react";
import {
  Image as ImageIcon,
  RefreshCw,
  ImageOff,
  Upload,
  ZoomIn,
} from "lucide-react";
import TripAvatar from "./TripAvatar.jsx";
import { useEditorReadOnly } from './EditorAccess.js';
import Skeleton from './Skeleton.jsx';
import { updateTrip, useCloudMode, useTripRole } from "../lib/store.js";
import {
  MAX_FILE_BYTES,
  deleteDocEverywhere,
  formatBytes,
} from "../lib/docs.js";
import { saveTripCover } from "../lib/tripCover.js";
import { openLightbox } from "../lib/lightbox.js";
import { PEXELS_URL, fetchPexelsPhotos, hasPexelsKey } from "../lib/pexels.js";
import { useClampToViewport } from "../lib/useClampToViewport.js";
import { useI18n } from "../lib/i18n.js";

/**
 * The trip picture in the header, with a small popover to change it: shuffle a
 * Pexels photo of the first destination's country, upload your own cover, or
 * clear it back to the placeholder. Upload and clearing work with no Pexels key; only the
 * automatic photo needs one.
 */
export default function TripPhotoControl({ trip }) {
  const { t } = useI18n();
  const cloudMode = useCloudMode();
  const role = useTripRole(trip.id);
  const [open, setOpen] = useState(false);
  const [photos, setPhotos] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // The picture actually shown (a live object URL for an uploaded cover, or
  // the remote photo) — what the preview opens.
  const [displayUrl, setDisplayUrl] = useState("");
  const readOnly = useEditorReadOnly();
  const boxRef = useRef(null);
  const menuRef = useRef(null);
  const inputRef = useRef(null);
  const shift = useClampToViewport(open, menuRef);

  const first = trip.destinations?.[0];
  const query = first?.country || first?.name || "";
  const canShuffle = hasPexelsKey() && Boolean(query);

  // A different first stop means a different set of candidate photos.
  useEffect(() => {
    setPhotos([]);
  }, [query]);

  useEffect(() => {
    if (!open) return undefined;
    const onAway = (e) => {
      if (!boxRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onAway);
    return () => document.removeEventListener("mousedown", onAway);
  }, [open]);

  async function shuffle() {
    if (!query) return;
    setLoading(true);
    try {
      let list = photos;
      if (list.length === 0) {
        list = await fetchPexelsPhotos(query, { perPage: 10 });
        setPhotos(list);
      }
      if (list.length === 0) return;
      // Step to the photo after the current one, wrapping around.
      const idx = list.indexOf(trip.photoUrl);
      updateTrip({ photoUrl: list[(idx + 1) % list.length], coverDoc: null });
      // A Places photo supersedes any uploaded cover — free its bytes.
      if (trip.coverDoc) deleteDocEverywhere(trip.coverDoc);
    } catch {
      /* leave the current picture */
    } finally {
      setLoading(false);
    }
  }

  async function ingest(file) {
    if (!file) return;
    setError("");
    if (!file.type.startsWith("image/")) {
      setError(t("cover.imageOnly"));
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError(
        t("docs.tooBig", {
          name: file.name,
          size: formatBytes(file.size),
          max: formatBytes(MAX_FILE_BYTES),
        }),
      );
      return;
    }
    setBusy(true);
    try {
      await saveTripCover({ tripId: trip.id, role, file, cloudMode });
      setOpen(false);
    } catch (err) {
      console.error("Cover upload failed", err);
      setError(t("cover.failed"));
    } finally {
      setBusy(false);
    }
  }

  if (readOnly) return (
    <button type="button" disabled={!displayUrl} aria-label={t('header.previewPhoto')}
      onClick={() => openLightbox(displayUrl)}>
      <TripAvatar trip={trip} size={44} onUrl={setDisplayUrl} />
    </button>
  );

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={t("header.editPicture")}
        className="group relative grid place-items-center overflow-hidden rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <TripAvatar trip={trip} size={44} onUrl={setDisplayUrl} />
        <span className="absolute inset-0 grid place-items-center bg-photo-shade/70 opacity-0 transition-opacity group-hover:opacity-100">
          <ImageIcon size={16} className="text-on-photo" />
        </span>
      </button>

      {open && (
        <div
          ref={menuRef}
          style={{ transform: `translate(${shift.x}px, ${shift.y}px)` }}
          className="popover absolute start-0 top-full z-40 mt-2 w-60 p-3 text-fg"
        >
          <p className="mb-2 text-xs text-subtle">
            {t("header.picture")}
          </p>
          <div className="flex flex-col gap-1.5">
            {displayUrl && (
              <button
                type="button"
                onClick={() => {
                  openLightbox(displayUrl);
                  setOpen(false);
                }}
                className="btn-soft w-full justify-start"
              >
                <ZoomIn size={16} /> {t("header.previewPhoto")}
              </button>
            )}
            {canShuffle && (
              <button
                type="button"
                onClick={shuffle}
                disabled={loading || busy}
                className="btn-soft w-full justify-start disabled:opacity-60"
              >
                {loading ? <Skeleton /> : <RefreshCw size={16} />}
                {t("header.shufflePhoto")}
              </button>
            )}
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={busy || loading}
              className="btn-ghost w-full justify-start disabled:opacity-60"
            >
              {busy ? (
                <Skeleton />
              ) : (
                <Upload size={16} />
              )}
              {t("header.uploadPhoto")}
            </button>
            {(trip.photoUrl || trip.coverDoc) && (
              <button
                type="button"
                onClick={() => {
                  updateTrip({ photoUrl: "", coverDoc: null });
                  if (trip.coverDoc) deleteDocEverywhere(trip.coverDoc);
                }}
                className="btn-ghost w-full justify-start"
              >
                <ImageOff size={16} /> {t("header.useEmoji")}
              </button>
            )}
          </div>

          <p className="mt-2 text-xs text-subtle">
            {canShuffle
              ? t("header.pictureFromFirst", { place: query })
              : hasPexelsKey()
                ? t("header.pictureHint")
                : t("header.pictureUploadOnly")}
          </p>

          {canShuffle && (
            <p className="mt-1 text-xs text-subtle">
              <a
                href={PEXELS_URL}
                target="_blank"
                rel="noreferrer noopener"
                className="underline hover:text-fg"
              >
                {t("photo.pexels")}
              </a>
            </p>
          )}

          {error && (
            <p role="alert" className="mt-2 text-xs text-danger">
              {error}
            </p>
          )}

          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            hidden
            aria-label={t('header.uploadPhoto')}
            onChange={(e) => {
              ingest(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      )}
    </div>
  );
}
