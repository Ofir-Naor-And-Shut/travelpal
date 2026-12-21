import { useEffect, useState } from "react";
import { Image as ImageIcon } from "lucide-react";
import { objectUrlFor } from "../lib/docs.js";

/**
 * A trip's picture, in order of preference: an uploaded cover (a blob in
 * IndexedDB/Storage), then a Pexels photo URL, then `fallback` if given,
 * else a flat placeholder tile.
 *
 * `cover` fills the parent (the picker card banner); otherwise it's a small
 * rounded thumbnail sized by `size`. A remote photo that fails to load falls
 * back to the same no-photo rendering rather than showing a broken image.
 *
 * `emojiClassName` is still accepted for older callers but no longer styles
 * anything — the placeholder is a neutral tile, not an emoji.
 */
export default function TripAvatar({
  trip,
  size = 20,
  cover = false,
  className = "",
  onUrl,
  fallback,
}) {
  const [failedUrl, setFailedUrl] = useState("");
  const [blobUrl, setBlobUrl] = useState("");
  const coverDoc = trip?.coverDoc;

  // Resolve an uploaded cover to an object URL, revoking it when the doc
  // changes or the component unmounts so the blob isn't pinned in memory.
  useEffect(() => {
    let alive = true;
    let created = "";
    if (coverDoc?.id) {
      objectUrlFor(coverDoc.id, coverDoc.storagePath).then((url) => {
        if (!alive) {
          if (url) URL.revokeObjectURL(url);
          return;
        }
        created = url || "";
        setBlobUrl(url || "");
      });
    } else {
      setBlobUrl("");
    }
    return () => {
      alive = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [coverDoc?.id, coverDoc?.storagePath]);

  const remote =
    trip?.photoUrl && trip.photoUrl !== failedUrl ? trip.photoUrl : "";
  const url = blobUrl || remote;

  // Report the actually-shown URL (a live object URL for an uploaded cover, or
  // the remote photo) so a parent can preview exactly what's displayed.
  useEffect(() => {
    onUrl?.(url);
  }, [url, onUrl]);

  if (url) {
    const onError = () => {
      if (!blobUrl) {
        setFailedUrl(trip.photoUrl);
      }
    };
    if (cover) {
      return (
        <img
          src={url}
          loading="lazy"
          decoding="async"
          alt=""
          aria-hidden
          onError={onError}
          className={`h-full w-full object-cover ${className}`}
        />
      );
    }
    return (
      <img
        src={url}
        loading="lazy"
        alt=""
        aria-hidden
        onError={onError}
        style={{ width: size, height: size }}
        className={`shrink-0 rounded-md object-cover ${className}`}
      />
    );
  }

  if (fallback !== undefined) return fallback;

  if (cover) {
    return (
      <span
        aria-hidden
        className={`grid h-full w-full place-items-center bg-raised text-subtle ${className}`}
      >
        <ImageIcon size={20} />
      </span>
    );
  }

  return (
    <span
      aria-hidden
      style={{ width: size, height: size }}
      className={`grid shrink-0 place-items-center rounded-md bg-raised text-subtle ${className}`}
    >
      <ImageIcon size={Math.max(12, Math.round(size * 0.5))} />
    </span>
  );
}
