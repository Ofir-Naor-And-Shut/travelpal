import { useEffect, useRef, useState } from "react";
import Sheet from './Sheet.jsx';
import ConfirmSheet from './ConfirmSheet.jsx';
import PlanLimit from './PlanLimit.jsx';
import PlusOffer from './PlusOffer.jsx';
import { usePlanning } from '../lib/planning.js';
import { Check, Copy, Eye, Pencil, Send, Trash2, X } from "lucide-react";
import SectionPicker from './SectionPicker.jsx';
import TripPresentation from './TripPresentation.jsx';
import { legacySections, presets } from '../lib/tripSections.js';
import {
  cancelPendingInvite,
  saveShareLink,
  inviteEditor,
  listCollaborators,
  listPendingInvites,
  listShareLinks,
  removeCollaborator,
  revokeShareLink,
} from "../lib/sharing.js";
import { shareLinkUrl } from "../lib/router.js";
import { useI18n } from "../lib/i18n.js";

const looksLikeEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

/**
 * Owner-only sharing panel: invite editors by email (immediately if they
 * already have an account, otherwise a pending invite that resolves itself
 * the moment that email signs up — see supabase/schema.sql), and create/
 * revoke view-only links anyone can open without an account.
 */
export default function ShareModal({ trip, onClose }) {
  const { t } = useI18n();
  const { usage } = usePlanning();
  const [collaborators, setCollaborators] = useState([]);
  const [removing, setRemoving] = useState(null);
  const [pending, setPending] = useState([]);
  const [links, setLinks] = useState([]);
  const [loadError, setLoadError] = useState(false);

  const [email, setEmail] = useState("");
  const [inviteState, setInviteState] = useState("idle"); // idle | sending | added | pending | error
  const [emailSent, setEmailSent] = useState(true);

  const [label, setLabel] = useState("");
  const [editors, setEditors] = useState(false);
  const [editing, setEditing] = useState(null);
  const [selected, setSelected] = useState(presets.friends);
  const [presenter, setPresenter] = useState('');
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState(false);
  const [notice, setNotice] = useState('');
  const linkList = useRef(null);
  const presentation = { sections: selected, presenter: presenter.trim(), message: message.trim() };
  const [creatingLink, setCreatingLink] = useState(false);
  const [copiedToken, setCopiedToken] = useState(null);
  const [actionError, setActionError] = useState(false);
  const seats = collaborators.length + pending.length;
  const seatsFull = usage?.collaborators_per_trip != null && seats >= usage.collaborators_per_trip;
  const linksFull = usage?.links_per_trip != null && links.length >= usage.links_per_trip;

  useEffect(() => {
    if (notice === 'share.created' || notice === 'share.saved') {
      linkList.current?.scrollIntoView({ block: 'start' });
    }
  }, [notice]);

  const refresh = () => {
    Promise.all([
      listCollaborators(trip.id),
      listPendingInvites(trip.id),
      listShareLinks(trip.id),
    ])
      .then(([c, p, l]) => {
        setCollaborators(c);
        setPending(p);
        setLinks(l);
      })
      .catch(() => setLoadError(true));
  };

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.id]);


  const submitInvite = async (e) => {
    e.preventDefault();
    if (inviteState === "sending" || seatsFull) return;
    if (!looksLikeEmail(email)) {
      setInviteState("error");
      return;
    }
    setInviteState("sending");
    try {
      const { status, emailSent: sent } = await inviteEditor(
        trip.id,
        email.trim(),
      );
      setInviteState(status);
      setEmailSent(sent ?? true);
      setEmail("");
      refresh();
    } catch (err) {
      if (err?.message === 'capacity.collaborators') {
        setInviteState('full');
        refresh();
        return;
      }
      setInviteState("error");
    }
  };

  const doRemoveCollaborator = async (userId) => {
    setActionError(false);
    try {
      await removeCollaborator(trip.id, userId);
      setInviteState('idle');
      refresh();
    } catch {
      setActionError(true);
    }
  };

  const doCancelInvite = async (id) => {
    setActionError(false);
    try {
      await cancelPendingInvite(id);
      setInviteState('idle');
      refresh();
    } catch {
      setActionError(true);
    }
  };

  function editLink(link) {
    setEditing(link?.token ?? null);
    setSelected(link ? link.presentation?.sections ?? legacySections : presets.friends);
    setLabel(link?.label ?? '');
    setPresenter(link?.presentation?.presenter ?? '');
    setMessage(link?.presentation?.message ?? '');
    setNotice('');
  }

  const doSaveLink = async () => {
    setActionError(false);
    setNotice('');
    setCreatingLink(true);
    try {
      const saved = await saveShareLink(trip.id, label, presentation, editing);
      setLinks(prev => [saved, ...prev.filter(l => l.token !== saved.token)]);
      editLink(null);
      setNotice(editing ? 'share.saved' : 'share.created');
    } catch (err) {
      if (err?.message === 'capacity.links') {
        setNotice('capacity.links');
        refresh();
        return;
      }
      setNotice(['PGRST204', '42703'].includes(err?.code) ? 'share.setup' : 'share.actionError');
    } finally {
      setCreatingLink(false);
    }
  };

  const doRevokeLink = async (token) => {
    if (!window.confirm(t("share.confirmRevoke"))) return;
    setActionError(false);
    try {
      await revokeShareLink(token);
      if (editing === token) editLink(null);
      setNotice('');
      setLinks(prev => prev.filter(link => link.token !== token));
    } catch {
      setActionError(true);
    }
  };

  const copyLink = async (token) => {
    const url = shareLinkUrl(token);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.prompt(t("share.copyLink"), url);
    }
    setCopiedToken(token);
    setTimeout(
      () => setCopiedToken((cur) => (cur === token ? null : cur)),
      2000,
    );
  };

  return (
    <Sheet wide label={t('nav.share')} onClose={onClose}>
      {close => <>
        <div className="flex items-center justify-between gap-4 bg-accent-soft p-6">
          <div className="min-w-0">
            <p className="display text-2xl font-medium text-fg">
              {t("nav.share")}
            </p>
            <p className="mt-1 hidden text-sm text-muted lg:block">{t("share.subtitle")}</p>
          </div>
          <button
            type="button"
            className="btn-ghost !px-2"
            onClick={close}
            aria-label={t("share.close")}
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex shrink-0 gap-2 border-b border-line px-4 py-2">
          {[false, true].map(edit => (
            <button key={String(edit)} type="button" aria-pressed={editors === edit}
              className={`btn-ghost ${editors === edit ? 'is-selected' : ''}`}
              onClick={() => setEditors(edit)}>{t(edit ? 'share.inviteLabel' : 'share.linkTitle')}</button>
          ))}
        </div>
        <div key={String(editors)} className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 lg:p-6">
          {loadError && (
            <p role="alert" className="text-sm text-danger">
              {t("share.loadError")}
            </p>
          )}
          {actionError && (
            <p role="alert" className="text-sm text-danger">
              {t("share.actionError")}
            </p>
          )}

          {/* Editor invites */}
          {editors ? <section>
            <h3 className="mb-2 text-sm font-medium text-fg">
              {t("share.inviteLabel")}
            </h3>
            {usage?.collaborators_per_trip != null && <p className="mb-2 text-xs text-muted">
              {t('capacity.seats', { used: seats, limit: usage.collaborators_per_trip })}
            </p>}
            <form onSubmit={submitInvite} noValidate className="flex gap-2">
              <input
                type="email"
                inputMode="email"
                dir="ltr"
                aria-label={t('share.emailPlaceholder')}
                autoComplete="email"
                className="field min-w-0 flex-1"
                placeholder={t("share.emailPlaceholder")}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (inviteState !== 'sending') setInviteState('idle');
                }}
                aria-invalid={inviteState === "error"}
              />
              <button
                type="submit"
                className="btn-primary shrink-0"
                disabled={inviteState === "sending" || seatsFull}
              >
                <Send size={14} />
                {inviteState === "sending"
                  ? t("share.inviting")
                  : t("share.invite")}
              </button>
            </form>
            {inviteState === 'owner' && <p role="status" className="mt-2 text-xs text-muted">{t('capacity.owner')}</p>}
            {(seatsFull || inviteState === 'full') && <>
              <p role="status" className="mt-2 text-sm text-muted">{t('capacity.collaborators')}</p>
              <PlusOffer feature="collaborators" />
            </>}
            {inviteState === "error" && (
              <p role="alert" className="mt-2 text-xs text-danger">
                {looksLikeEmail(email)
                  ? t("share.inviteError")
                  : t("auth.invalidEmail")}
              </p>
            )}
            {inviteState === "added" && (
              <p className="mt-2 text-xs text-positive">{t("share.invited")}</p>
            )}
            {inviteState === 'dailyLimit' && (
              <div role="status"><PlanLimit feature="share" /></div>
            )}
            {inviteState === "pending" && (
              <p className="mt-2 text-xs text-muted">
                {t(
                  emailSent
                    ? "share.invitePending"
                    : "share.invitePendingNoEmail",
                )}
              </p>
            )}

            <ul className="mt-3 space-y-1.5">
              {collaborators.length === 0 && pending.length === 0 && (
                <li className="text-xs text-muted">
                  {t("share.noCollaborators")}
                </li>
              )}
              {collaborators.map((c) => (
                <li
                  key={c.user_id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-raised px-3 py-2 text-sm"
                >
                  <span className="min-w-0 truncate text-fg">
                    {c.email}
                    {c.status !== "accepted" && (
                      <span className="ms-2 rounded border border-line px-1 text-2xs text-muted">
                        {t("share.awaitingAccept")}
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    className="btn-ghost !px-2 !py-1 text-xs"
                    onClick={() => c.status === 'accepted' ? setRemoving(c) : doRemoveCollaborator(c.user_id)}
                    aria-label={t("share.removeCollaborator", {
                      email: c.email,
                    })}
                  >
                    <Trash2 size={13} />
                  </button>
                </li>
              ))}
              {pending.map((p) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-raised px-3 py-2 text-sm"
                >
                  <span className="min-w-0 truncate text-fg">
                    {p.email}
                    <span className="ms-2 rounded border border-line px-1 text-2xs text-muted">
                      {t("share.pendingInvites")}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="btn-ghost !px-2 !py-1 text-xs"
                    onClick={() => doCancelInvite(p.id)}
                    aria-label={t("share.cancelInvite", { email: p.email })}
                  >
                    <Trash2 size={13} />
                  </button>
                </li>
              ))}
            </ul>
          </section> : <section className="space-y-5">
            <p className="text-sm text-muted">{t('share.linkHint')}</p>
            {usage?.links_per_trip != null && <p className="text-xs text-muted">
              {t('capacity.activeLinks', { used: links.length, limit: usage.links_per_trip })}
            </p>}
            {!editing && (linksFull || notice === 'capacity.links') && <>
              {notice !== 'capacity.links' && <p role="status" className="text-sm text-muted">{t('capacity.links')}</p>}
              <PlusOffer feature="links" />
            </>}
            <fieldset className="space-y-4" disabled={creatingLink}>
              <SectionPicker value={selected} onChange={setSelected} />
              <div className="grid gap-3 lg:grid-cols-2">
                <label className="text-sm">{t('share.presenter')}
                  <input className="field mt-1" dir="auto" maxLength={80} value={presenter} onChange={e => setPresenter(e.target.value)} />
                </label>
                <label className="text-sm">{t('share.labelPlaceholder')}
                  <input className="field mt-1" dir="auto" maxLength={100} value={label} onChange={e => setLabel(e.target.value)} />
                </label>
              </div>
              <label className="block text-sm">{t('share.message')}
                <textarea className="field mt-1" dir="auto" rows={2} maxLength={800} value={message} onChange={e => setMessage(e.target.value)} />
              </label>
            </fieldset>
            <ul className="space-y-2" ref={linkList}>
              {links.length === 0 && (
                <li className="text-xs text-muted">{t("share.noLinks")}</li>
              )}
              {links.map((l) => (
                <li
                  key={l.token}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-raised px-3 py-2 text-sm"
                >
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="truncate font-medium">{l.label || l.presentation?.presenter || t('share.linkTitle')}</p>
                    <p className="text-xs text-muted">{l.presentation?.sections
                      ? l.presentation.sections.map(id => t(id === 'photos' ? 'sections.publicPhotos' : `sections.${id}`)).join(' · ') || t('share.onlyTitle')
                      : t('share.legacy')}</p>
                  </div>
                  <span className="flex shrink-0 items-center gap-1">
                    <button type="button" className="icon-btn" disabled={creatingLink} onClick={event => {
                      editLink(l);
                      event.currentTarget.closest('section').scrollIntoView({ block: 'start' });
                    }} title={t('share.edit')} aria-label={t('share.edit')}><Pencil size={15} /></button>
                    <button
                      type="button"
                      className="btn-ghost !px-2 !py-1 text-xs"
                      onClick={() => copyLink(l.token)}
                      aria-label={t("share.copyLink")}
                    >
                      {copiedToken === l.token ? (
                        <Check size={14} className="text-positive" />
                      ) : (
                        <Copy size={13} />
                      )}
                      {t(copiedToken === l.token ? 'share.linkCopied' : 'share.copyLink')}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost !px-2 !py-1 text-xs"
                      disabled={creatingLink}
                      onClick={() => doRevokeLink(l.token)}
                      aria-label={t("share.revokeLink")}
                    >
                      <Trash2 size={13} />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </section>}
        </div>
        {!editors && <footer className="shrink-0 border-t border-line p-4">
          {notice && <p role="status" className={`mb-2 text-sm ${['share.saved','share.created'].includes(notice) ? 'text-positive' : 'text-danger'}`}>{t(notice)}</p>}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {editing && <button type="button" disabled={creatingLink} className="btn-ghost" onClick={() => editLink(null)}>{t('agent.confirm.cancel')}</button>}
            <button type="button" className="btn-soft" onClick={() => setPreview(true)}><Eye size={16} />{t('share.preview')}</button>
            <button type="button" className="btn-primary" onClick={doSaveLink} disabled={creatingLink || (!editing && linksFull)}>
              {t(creatingLink ? (editing ? 'share.saving' : 'share.creatingLink') : editing ? 'share.save' : 'share.createLink')}
            </button>
          </div>
        </footer>}
        {removing && <ConfirmSheet title={t('share.confirmRemoveTitle')}
          message={t('share.confirmRemove', {email: removing.email})}
          onClose={() => setRemoving(null)} onConfirm={() => doRemoveCollaborator(removing.user_id)} />}
        {preview && <Sheet wide label={t('share.preview')} onClose={() => setPreview(false)}>
          {dismiss => <>
            <header className="flex shrink-0 items-center justify-between border-b border-line px-5 py-2">
              <h3>{t('share.preview')}</h3>
              <button type="button" className="icon-btn" aria-label={t('docs.closePreview')} onClick={dismiss}><X size={18} /></button>
            </header>
            <div className="min-h-0 overflow-auto bg-canvas"><TripPresentation trip={trip} presentation={presentation} preview /></div>
          </>}
        </Sheet>}
      </>}
    </Sheet>
  );
}
