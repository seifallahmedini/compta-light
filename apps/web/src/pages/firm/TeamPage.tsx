import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { FirmInvitationInputSchema, type FirmMember } from '@compta/domain';
import { ApiError } from '../../api/client';
import { useMe } from '../../auth/useMe';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';
import { Icon } from '../../components/Icon';
import { Loading } from '../../components/Loading';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { initials } from '../../layout/UserMenu';
import {
  createFirmInvitation,
  fetchFirm,
  firmQueryKey,
  portfolioQueryKey,
  removeFirmMember,
  revokeFirmInvitation,
  setAssignees,
} from './queries';

const t = fr.firm;
const nameOf = (m: { fullName: string | null; email: string }) => m.fullName || m.email;
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

function InviteCard() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string>();
  const [created, setCreated] = useState<{ email: string; link: string; expiresAt: string } | null>(
    null,
  );
  const invite = useMutation({
    mutationFn: createFirmInvitation,
    onSuccess: async (inv) => {
      setCreated(inv);
      setEmail('');
      await queryClient.invalidateQueries({ queryKey: firmQueryKey });
    },
  });
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = FirmInvitationInputSchema.safeParse({ email });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message);
    setError(undefined);
    invite.mutate(parsed.data.email);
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
        {created.expiresAt && (
          <p className="invite-expiry">{t.expires(shortDate(created.expiresAt))}</p>
        )}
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
          label={t.inviteEmail}
          type="email"
          autoComplete="off"
          placeholder="nom@cabinet.tn"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={error}
        />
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

function RemoveDialog({ member, onClose }: { member: FirmMember; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const remove = useMutation({
    mutationFn: () => removeFirmMember(member.userId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['firm'] });
      toast(t.removed(nameOf(member)));
      onClose();
    },
  });
  return (
    <Modal title={t.removeTitle(nameOf(member))} text={t.removeText} onClose={onClose}>
      {remove.error && (
        <Alert>{remove.error instanceof ApiError ? remove.error.message : fr.errors.generic}</Alert>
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
    </Modal>
  );
}

/** Collaborators × clients: who works on which file (admins see every file anyway). */
function AccessGrid({
  members,
  clients,
}: {
  members: FirmMember[];
  clients: { tenantId: string; name: string; assignees: string[] }[];
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const collaborators = members.filter((m) => m.role === 'collaborator');
  // The box answers at once; the server's answer confirms it, or puts it back.
  const [shown, setShown] = useState<Record<string, string[]>>({});
  const assigneesOf = (c: { tenantId: string; assignees: string[] }) =>
    shown[c.tenantId] ?? c.assignees;
  const save = useMutation({
    mutationFn: (v: { tenantId: string; name: string; userIds: string[] }) =>
      setAssignees(v.tenantId, v.userIds),
    onMutate: (v) => setShown((all) => ({ ...all, [v.tenantId]: v.userIds })),
    onSuccess: async (_d, v) => {
      await queryClient.invalidateQueries({ queryKey: firmQueryKey });
      await queryClient.invalidateQueries({ queryKey: portfolioQueryKey });
      toast(t.accessSaved(v.name));
    },
    onError: (e, v) => {
      setShown(({ [v.tenantId]: _dropped, ...rest }) => rest);
      toast(e instanceof ApiError ? e.message : fr.errors.generic, 'error');
    },
  });
  return (
    <section className="card access-card" aria-labelledby="access-title">
      <h2 id="access-title" className="card-title">
        {t.accessTitle}
      </h2>
      <p className="card-sub">{t.accessSub}</p>
      {collaborators.length === 0 ? (
        <p className="muted">{t.noCollaborators}</p>
      ) : clients.length === 0 ? (
        <p className="muted">{t.noClients}</p>
      ) : (
        <div className="access-scroll">
          <table className="data-table access-table">
            <caption className="visually-hidden">{t.accessTitle}</caption>
            <thead>
              <tr>
                <th scope="col">{t.colClient}</th>
                {collaborators.map((c) => (
                  <th key={c.userId} scope="col" className="access-person">
                    {nameOf(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {clients.map((client) => (
                <tr key={client.tenantId}>
                  <th scope="row">{client.name}</th>
                  {collaborators.map((c) => {
                    const current = assigneesOf(client);
                    const on = current.includes(c.userId);
                    return (
                      <td key={c.userId} className="access-cell">
                        <input
                          type="checkbox"
                          checked={on}
                          aria-label={t.accessLabel(nameOf(c), client.name)}
                          onChange={() =>
                            save.mutate({
                              tenantId: client.tenantId,
                              name: client.name,
                              userIds: on
                                ? current.filter((id) => id !== c.userId)
                                : [...current, c.userId],
                            })
                          }
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function TeamPage() {
  const me = useMe().data;
  const queryClient = useQueryClient();
  const toast = useToast();
  const firm = useQuery({ queryKey: firmQueryKey, queryFn: fetchFirm });
  const [removing, setRemoving] = useState<FirmMember | null>(null);
  const isAdmin = firm.data?.role === 'admin';
  const revoke = useMutation({
    mutationFn: (inv: { id: string; email: string }) => revokeFirmInvitation(inv.id),
    onSuccess: async (_d, inv) => {
      await queryClient.invalidateQueries({ queryKey: firmQueryKey });
      toast(t.revoked(inv.email));
    },
  });

  return (
    <div className="page members-page">
      <header className="page-head">
        <h1 className="page-title">{t.teamTitle}</h1>
        <p className="page-sub">{t.teamSub}</p>
      </header>
      {!firm.data ? (
        <Loading query={firm} />
      ) : (
        <div className="members-layout">
          <div className="members-main">
            <section className="card table-card" aria-label={t.teamTitle}>
              <table className="data-table members-table">
                <caption className="visually-hidden">{t.teamTitle}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t.colPerson}</th>
                    <th scope="col">{t.colRole}</th>
                    <th scope="col">{t.colSince}</th>
                    {isAdmin && <th scope="col" />}
                  </tr>
                </thead>
                <tbody>
                  {firm.data.members.map((m) => {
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
                          <span
                            className="badge"
                            data-role={m.role === 'admin' ? 'owner' : 'accountant'}
                          >
                            {t.roles[m.role]}
                          </span>
                        </td>
                        <td className="member-since">{shortDate(m.joinedAt)}</td>
                        {isAdmin && (
                          <td className="row-actions">
                            {m.role === 'collaborator' && (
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
            </section>

            {isAdmin && firm.data.invitations.length > 0 && (
              <section className="card pending-card" aria-labelledby="pending-title">
                <h2 id="pending-title" className="pending-title">
                  {t.pending}
                </h2>
                <ul className="pending-list" role="list">
                  {firm.data.invitations.map((inv) => (
                    <li key={inv.id}>
                      <span className="pending-email">{inv.email}</span>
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

            {isAdmin && <AccessGrid members={firm.data.members} clients={firm.data.clients} />}
          </div>
          <aside className="members-aside">
            {isAdmin ? (
              <InviteCard />
            ) : (
              <p className="card members-note">
                <Icon name="key" size={18} />
                {t.adminOnly}
              </p>
            )}
          </aside>
        </div>
      )}
      {removing && <RemoveDialog member={removing} onClose={() => setRemoving(null)} />}
    </div>
  );
}
