import { useContext, useEffect, useRef, useState } from "react";
import Sheet from './Sheet.jsx';
import PlusOffer from './PlusOffer.jsx';
import { usePlanning } from '../lib/planning.js';
import ConfirmSheet from './ConfirmSheet.jsx';
import { Download, Eye, LockKeyhole, Trash2, Upload, Users, X } from "lucide-react";
import {
  ICON_FOR,
  MAX_FILE_BYTES,
  deleteDocEverywhere,
  deleteFile,
  downloadDoc,
  formatBytes,
  kindOf,
  objectUrlFor,
  saveFile,
} from "../lib/docs.js";
import { attachmentTypes, attachmentUrl, changeSharing, removeAttachment, uploadAttachment, validAttachment } from '../lib/attachments.js';
import { AttachmentContext } from '../lib/useAttachments.js';
import { getSession, setLocalOnly } from "../lib/auth.js";
import { hasSupabase } from "../lib/supabase.js";
import {
  getActiveTrip,
  useCloudMode,
} from "../lib/store.js";
import { useI18n } from "../lib/i18n.js";

// Only browser-local files use the caller's trip metadata callbacks.
export default function DocumentsPanel({
  slot,
  docs = [],
  onAdd,
  onRemove,
  label,
  hint,
  compact = false,
}) {
  const { t } = useI18n();
  const cloudMode = useCloudMode();
  const { usage } = usePlanning();
  const [storageFull, setStorageFull] = useState(false);
  const attachments = useContext(AttachmentContext);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(null);
  const inputRef = useRef(null);

  const heading = label ?? t("docs.title");
  const dropHint = hint ?? t("docs.dropHint");

  async function ingest(fileList) {
    if (busy || (cloudMode && !attachments.ready)) return;
    const tripId = getActiveTrip().id;
    setBusy(true);
    try {
      const files = Array.from(fileList ?? []);
      if (!files.length) return;
      setError("");
      setStorageFull(false);

      for (const file of files) {
        if (getActiveTrip().id !== tripId || getSession()?.user.id !== (attachments.account ?? undefined)) return;
        if (file.size > MAX_FILE_BYTES) {
          setError(
            t("docs.tooBig", {
              name: file.name,
              size: formatBytes(file.size),
              max: formatBytes(MAX_FILE_BYTES),
            }),
          );
          continue;
        }
        if (cloudMode) {
          try {
            if (!await validAttachment(file)) {
              setError(t('docs.invalid'));
              continue;
            }
            const doc = await uploadAttachment(attachments.account, tripId, slot, file);
            attachments.update(doc);
          } catch (err) {
            if (err?.message === 'capacity.storage') {
              setStorageFull(true);
              continue;
            }
            setError(t('docs.uploadFailed', { name: file.name }));
          }
          continue;
        }
        const id = crypto.randomUUID?.() ?? Math.random().toString(36).slice(2);
        try {
          await saveFile(id, file);
        } catch {
          setError(t("docs.storeFailed", { name: file.name }));
          continue;
        }
        const meta = {
          id,
          name: file.name,
          type: file.type,
          size: file.size,
          addedAt: new Date().toISOString(),
        };
        if (getSession() || getActiveTrip().id !== tripId) {
          await deleteFile(id);
          return;
        }
        onAdd(meta);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(doc) {
    onRemove(doc);
    await deleteDocEverywhere(doc);
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h4 className="col-head">{heading}</h4>
        <span className="tabular text-xs text-subtle">
          {docs.length || t("docs.none")}{" "}
          {docs.length === 1 ? t("docs.file") : t("docs.files")}
        </span>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          ingest(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-center transition-colors ${
          compact ? "px-3 py-3" : "px-5 py-8"
        } ${dragging ? "border-accent bg-accent-soft" : "border-line-strong bg-raised/50"}`}
      >
        {!compact && <Upload size={16} className="mb-1 text-subtle" />}
        <p className="text-xs text-muted">
          {dropHint}{" "}
          <button
            type="button"
            disabled={busy || (cloudMode && !attachments.ready)}
            className="min-h-11 min-w-11 font-medium text-fg underline underline-offset-2 disabled:opacity-60"
            onClick={() => inputRef.current?.click()}
          >
            {t("docs.browse")}
          </button>
        </p>
        {cloudMode && <p role="status" className="text-xs text-muted">
          {t(attachments.failed ? 'docs.unavailable' : busy || !attachments.ready ? 'docs.loading' : 'docs.cloudHint', { size: formatBytes(MAX_FILE_BYTES) })}
        </p>}
        {cloudMode && usage?.storage_mb != null && <p className="text-xs text-muted">
          {t('capacity.allowance', { size: formatBytes(usage.storage_mb * 1048576) })}
        </p>}
        {!cloudMode && !compact && (
          <p className="text-xs text-subtle">
            {t("docs.privacy", { size: formatBytes(MAX_FILE_BYTES) })}
          </p>
        )}
        {hasSupabase && !cloudMode && (
          <p className="text-xs text-subtle">
            {t("docs.localOnlyNote")}{" "}
            <button
              type="button"
              className="font-medium text-fg underline underline-offset-2"
              onClick={() => setLocalOnly(false)}
            >
              {t("docs.signInLink")}
            </button>
          </p>
        )}
        <input
          ref={inputRef}
          type="file"
          accept={cloudMode ? attachmentTypes : undefined}
          multiple
          hidden
          aria-label={t('docs.browse')}
          onChange={(e) => {
            ingest(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {cloudMode && storageFull && <>
        <p role="alert" className="mt-2 text-sm text-danger">{t('capacity.storage')}</p>
        <PlusOffer feature="storage" />
      </>}
      {error && (
        <p role="alert" className="mt-2 text-xs font-medium text-danger">
          {error}
        </p>
      )}

      {docs.length > 0 && (
        <ul className="@container mt-2 divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
          {docs.map((doc) => {
            if (doc.attachment) return <AttachmentRow key={doc.id} doc={doc} />;
            const kind = kindOf(doc.type, doc.name);
            const Icon = ICON_FOR[kind];
            return (
              <li
                key={doc.id}
                className="flex flex-wrap items-center justify-end gap-x-2 px-3 py-2 text-sm"
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-md bg-raised text-muted">
                  <Icon size={16} />
                </span>
                <span className="min-w-0 flex-1 basis-[calc(100%-3rem)] @[360px]:basis-0">
                  <bdi className="block font-medium text-fg [overflow-wrap:anywhere]">
                    {doc.name}
                  </bdi>
                  <span className="tabular block text-xs text-muted">
                    {formatBytes(doc.size)}
                    {doc.storagePath && ` · ${t('docs.legacy')}`}
                  </span>
                </span>

                {kind !== "file" && (
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setPreview(doc)}
                    aria-label={t("docs.preview", { name: doc.name })}
                  >
                    <Eye size={16} />
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => downloadDoc(doc.id, doc.name, doc.storagePath)}
                  aria-label={t("docs.download", { name: doc.name })}
                >
                  <Download size={16} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => handleDelete(doc)}
                  aria-label={t("docs.delete", { name: doc.name })}
                >
                  <Trash2 size={16} />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {preview && (
        <PreviewModal doc={preview} onClose={() => setPreview(null)} />
      )}
    </div>
  );
}

export function AttachmentRow({ doc, tag }) {
  const { t } = useI18n();
  const { account, update, ready } = useContext(AttachmentContext);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [preview, setPreview] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const own = account === doc.uploader_id;
  const Visibility = doc.shared ? Users : LockKeyhole;
  const Icon = ICON_FOR[kindOf(doc.type, doc.name)];

  async function run(action) {
    setFailed(false);
    setBusy(true);
    try {
      if (action === 'delete') {
        await removeAttachment(doc);
        update(doc, true);
      } else if (action === 'share') {
        update(await changeSharing(doc, !doc.shared));
      } else {
        const url = await attachmentUrl(doc);
        const link = document.createElement('a');
        link.href = url;
        link.download = doc.name;
        link.click();
        URL.revokeObjectURL(url);
      }
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return <li className="flex flex-wrap items-center gap-x-2 px-3 py-2 text-sm">
    <Icon size={17} className="shrink-0 text-muted" aria-hidden />
    <div className="min-w-0 flex-1 basis-[calc(100%-2rem)]">
      <bdi className="block font-medium text-fg [overflow-wrap:anywhere]">{doc.name}</bdi>
      <div className="flex flex-wrap items-center gap-1 text-xs text-muted">
        <Visibility size={13} aria-hidden />{t(doc.shared ? 'docs.shared' : 'docs.private')} · {formatBytes(doc.size)}
        {tag && <span className="min-w-0">{tag}</span>}
      </div>
    </div>
    <div className="flex w-full flex-wrap items-center justify-end gap-1">
      {own && <button type="button" className="me-auto min-h-11 text-start text-xs font-medium text-accent-ink hover:underline"
        disabled={busy || !ready} onClick={() => doc.shared ? run('share') : setConfirm('share')}>
        {t(doc.shared ? 'docs.unshare' : 'docs.share')}
      </button>}
      <button type="button" className="icon-btn min-h-11 min-w-11" onClick={() => setPreview(true)} aria-label={t('docs.preview', { name: doc.name })}><Eye size={16} /></button>
      <button type="button" className="icon-btn min-h-11 min-w-11" disabled={busy} onClick={() => run('download')} aria-label={t('docs.download', { name: doc.name })}><Download size={16} /></button>
      {own && <button type="button" className="icon-btn min-h-11 min-w-11" disabled={busy || !ready} onClick={() => setConfirm('delete')} aria-label={t('docs.delete', { name: doc.name })}><Trash2 size={16} /></button>}
    </div>
    {failed && <p role="alert" className="text-xs text-danger">{t('docs.actionFailed')}</p>}
    {confirm && <ConfirmSheet title={t(confirm === 'share' ? 'docs.share' : 'docs.deleteFile')}
      message={t(confirm === 'share' ? 'docs.shareConfirm' : 'docs.deleteConfirm', { name: doc.name })}
      onClose={() => setConfirm(null)} onConfirm={() => run(confirm)} />}
    {preview && <PreviewModal doc={doc} onClose={() => setPreview(false)} />}
  </li>;
}

export function PreviewModal({ doc, onClose }) {
  const { t } = useI18n();
  const [url, setUrl] = useState(null);

  useEffect(() => {
    let revoked = false;
    let current = null;

    const source = doc.attachment ? attachmentUrl(doc) : objectUrlFor(doc.id, doc.storagePath);
    source.catch(() => null).then((next) => {
      // The modal may have closed while we were reading from IndexedDB.
      if (revoked) {
        if (next) URL.revokeObjectURL(next);
        return;
      }
      current = next;
      setUrl(next || '');
    });

    return () => {
      revoked = true;
      if (current) URL.revokeObjectURL(current);
    };
  }, [doc]);

  const kind = kindOf(doc.type, doc.name);

  return (
    <Sheet label={doc.name} wide centered={kind === 'pdf'} onClose={onClose}>
      {close => <>
        <div className="flex items-center justify-between gap-4 border-b border-line px-4 py-3">
          <p className="truncate text-sm font-medium">{doc.name}</p>
          <button
            type="button"
            className="btn-ghost !px-2"
            onClick={close}
            aria-label={t("docs.closePreview")}
          >
            <X size={18} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto bg-raised p-3">
          {!url ? (
            <p className="p-8 text-center text-sm text-muted">
              {t(url === null ? 'docs.loading' : 'docs.actionFailed')}
            </p>
          ) : kind === "image" ? (
            <img
              src={url}
              alt={doc.name}
              className="mx-auto max-h-[70vh] rounded-lg object-contain"
            />
          ) : (
            <iframe
              src={url}
              title={doc.name}
              className="h-[70vh] w-full rounded-lg border-0 bg-surface"
            />
          )}
        </div>
      </>}
    </Sheet>
  );
}
