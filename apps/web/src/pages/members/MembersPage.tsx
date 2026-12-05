import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loading } from '../../components/Loading';
import { useEffect, useId, useState, type FormEvent } from 'react';
import {
  InvitationInputSchema,
  type CreatedInvitation,
  type Member,
  type MemberRole,
} from '@compta/domain';
import { ApiError } from '../../api/client';
import { useMe } from '../../auth/useMe';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';
import { Icon } from '../../components/Icon';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { initials } from '../../layout/UserMenu';
import {
  createInvitation,
  fetchMembers,
  membersKey,
  removeMember,
  revokeInvitation,
} from './queries';

const t = fr.members;
const roleLabel = (r: MemberRole) => fr.dashboard.roles[r];
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const nameOf = (m: Member) => m.fullName || m.email;

function InviteCard() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const roleId = useId();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<MemberRole>('accountant');
  const [error, setError] = useState<string>();
  const [created, setCreated] = useState<CreatedInvitation | null>(null);

  const invite = useMutation({
    mutationFn: createInvitation,
    onSuccess: async (inv) => {
      setCreated(inv);
      setEmail('');
      await queryClient.invalidateQueries({ queryKey: membersKey });
    },
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = InvitationInputSchema.safeParse({ email, role });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    setError(undefined);
    invite.mutate(parsed.data);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(created!.link);
      toast(t.linkCopied);
    } catch {
      toast(fr.declaration.copyFailed, 'error');
    }
  };

  if (created) {
    return (
      <section className="card invite-card" aria-labelledby="invite-title">
        <h2 id="invite-title" className="invite-title">
          {t.linkReady(created.email)}
        </h2>
        <p className="card-sub">{t.linkText}</p>
        <div className="invite-link">
          <Icon name="link" size={16} />
          <input
            readOnly
            value={created.link}
            aria-label={t.linkReady(created.email)}
            onFocus={(e) => e.currentTarget.select()}
          />
        </div>
        <p className="invite-expiry">{t.expires(shortDate(created.expiresAt))}</p>
        <div className="invite-actions">
          <button type="button" className="button-primary button-icon" onClick={copy} autoFocus>
            <Icon name="copy" size={16} />
            {t.copyLink}
          </button>
          <button type="button" className="button-secondary" onClick={() => setCreated(null)}>
            {t.done}
          </button>
        </div>
      </section>
    );
  }

  const serverError =
    invite.error instanceof ApiError
      ? invite.error.message
      : invite.error
        ? fr.errors.generic
        : null;

  return (
    <section className="card invite-card" aria-labelledby="invite-title">
      <h2 id="invite-title" className="invite-title">
        {t.inviteTitle}
      </h2>
      <p className="card-sub">{t.inviteText}</p>
      <form className="form" onSubmit={onSubmit} noValidate>
        {serverError && <Alert>{serverError}</Alert>}
        <Field
          label={t.email}
          type="email"
          autoComplete="off"
          placeholder="nom@cabinet.tn"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={error}
        />
        <div className="field">
          <label htmlFor={roleId}>{t.role}</label>
          <select
            id={roleId}
            className="select"
            value={role}
            onChange={(e) => setRole(e.target.value as MemberRole)}
            aria-describedby={`${roleId}-hint`}
          >
            <option value="accountant">{roleLabel('accountant')}</option>
            <option value="owner">{roleLabel('owner')}</option>
          </select>
          <p id={`${roleId}-hint`} className="field-hint">
            {t.roleHint[role]}
          </p>
        </div>
        <button type="submit" className="button-primary button-icon" disabled={invite.isPending}>
          {invite.isPending ? (
            <span className="spinner" aria-hidden="true" />
          ) : (
            <Icon name="link" size={16} />
          )}
          {invite.isPending ? t.inviting : t.invite}
        </button>
      </form>
    </section>
  );
}

function RemoveDialog({ member, onClose }: { member: Member; onClose: () => void }) {
  const titleId = useId();
  const queryClient = useQueryClient();
  const toast = useToast();
  const remove = useMutation({
    mutationFn: () => removeMember(member.userId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: membersKey });
      toast(t.removed(nameOf(member)));
      onClose();
    },
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal-head">
          <div>
            <h2 id={titleId}>{t.removeTitle(nameOf(member))}</h2>
            <p className="modal-sub">{t.removeText}</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label={t.close}>
            <Icon name="x" size={18} />
          </button>
        </div>
        {remove.error && (
          <Alert>
            {remove.error instanceof ApiError ? remove.error.message : fr.errors.generic}
          </Alert>
        )}
        <div className="modal-actions">
          <button type="button" className="button-secondary" onClick={onClose}>
            {t.cancel}
          </button>
          <button
            type="button"
            className="button-danger-solid"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
            autoFocus
          >
            {remove.isPending && <span className="spinner" aria-hidden="true" />}
            {t.removeConfirm}
          </button>
        </div>
      </div>
    </div>
  );
}

export function MembersPage() {
  const me = useMe().data;
  const queryClient = useQueryClient();
  const toast = useToast();
  const isOwner = me?.role === 'owner';
  const [removing, setRemoving] = useState<Member | null>(null);
  const list = useQuery({ queryKey: membersKey, queryFn: fetchMembers });
  const revoke = useMutation({
    mutationFn: (inv: { id: string; email: string }) => revokeInvitation(inv.id),
    onSuccess: async (_d, inv) => {
      await queryClient.invalidateQueries({ queryKey: membersKey });
      toast(t.revoked(inv.email));
    },
  });

  return (
    <div className="page members-page">
      <header className="page-head">
        <h1 className="page-title">{t.title}</h1>
        <p className="page-sub">{t.sub}</p>
      </header>

      <div className="members-layout">
        <div className="members-main">
          <section className="card table-card" aria-label={t.title}>
            {!list.data ? (
              <Loading query={list} />
            ) : (
              <table className="data-table members-table">
                <thead>
                  <tr>
                    <th scope="col">{t.colPerson}</th>
                    <th scope="col">{t.colRole}</th>
                    <th scope="col">{t.colSince}</th>
                    {isOwner && <th scope="col" />}
                  </tr>
                </thead>
                <tbody>
                  {list.data.members.map((m) => {
                    const mine = m.userId === me?.user.id;
                    return (
                      <tr key={m.userId}>
                        <td>
                          <span className="member">
                            <span className="avatar" aria-hidden="true">
                              {initials(m)}
                            </span>
                            <span className="member-text">
                              <span className="member-name">
                                {nameOf(m)}
                                {mine && <span className="member-you"> ({t.you})</span>}
                              </span>
                              {m.fullName && <span className="member-email">{m.email}</span>}
                            </span>
                          </span>
                        </td>
                        <td>
                          <span className="badge" data-role={m.role}>
                            {roleLabel(m.role)}
                          </span>
                        </td>
                        <td className="member-since">{shortDate(m.joinedAt)}</td>
                        {isOwner && (
                          <td className="row-actions">
                            {!mine && (
                              <button
                                type="button"
                                className="button-danger-quiet button-small"
                                aria-label={t.removeLabel(nameOf(m))}
                                onClick={() => setRemoving(m)}
                              >
                                {t.remove}
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>

          {isOwner && (list.data?.invitations.length ?? 0) > 0 && (
            <section className="card pending-card" aria-labelledby="pending-title">
              <h2 id="pending-title" className="pending-title">
                {t.pending}
              </h2>
              <ul className="pending-list" role="list">
                {list.data!.invitations.map((inv) => (
                  <li key={inv.id}>
                    <span className="pending-email">{inv.email}</span>
                    <span className="badge" data-role={inv.role}>
                      {roleLabel(inv.role)}
                    </span>
                    <span className="pending-expiry">{t.expires(shortDate(inv.expiresAt))}</span>
                    <button
                      type="button"
                      className="button-danger-quiet button-small"
                      aria-label={t.revokeLabel(inv.email)}
                      disabled={revoke.isPending}
                      onClick={() => revoke.mutate(inv)}
                    >
                      {t.revoke}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside className="members-aside">
          {isOwner ? (
            <InviteCard />
          ) : (
            <p className="card members-note">
              <Icon name="key" size={18} />
              {t.ownerOnly}
            </p>
          )}
        </aside>
      </div>

      {removing && <RemoveDialog member={removing} onClose={() => setRemoving(null)} />}
    </div>
  );
}
