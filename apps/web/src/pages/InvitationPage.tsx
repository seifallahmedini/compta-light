import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loading } from '../components/Loading';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { PasswordSchema } from '@compta/domain';
import { ApiError } from '../api/client';
import { Alert } from '../components/Alert';
import { Field } from '../components/Field';
import { PasswordField } from '../components/PasswordField';
import { fr } from '../i18n/fr';
import { AuthLayout } from './AuthLayout';
import { acceptInvitation, fetchInvitation } from './members/queries';
import { acceptFirmInvitation, fetchFirmInvitation } from './firm/queries';

const t = fr.invitation;

/**
 * Public page behind a one-time link: join a company (or, with `firm`, an accounting firm as a
 * collaborator), with a new or an existing account.
 */
export function InvitationPage({ firm = false }: { firm?: boolean }) {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();

  const preview = useQuery({
    queryKey: ['invitation', firm ? 'firm' : 'company', token],
    queryFn: async () => {
      if (!firm) {
        const inv = await fetchInvitation(token);
        return { ...inv, name: inv.companyName, role: inv.role as string };
      }
      const inv = await fetchFirmInvitation(token);
      return { ...inv, name: inv.firmName, role: 'collaborator' };
    },
    retry: false,
  });
  const accept = useMutation({
    mutationFn: (): Promise<{ tenantId: string | null }> => {
      const body = { password, fullName: fullName.trim() || undefined };
      return firm ? acceptFirmInvitation(token, body) : acceptInvitation(token, body);
    },
    onSuccess: (joined) => {
      // A previous session's data must not show under the new company.
      queryClient.removeQueries();
      navigate(joined.tenantId ? '/' : '/cabinet', { replace: true });
    },
  });

  if (preview.isPending) {
    return (
      <AuthLayout title={fr.app.name} intro="">
        <Loading />
      </AuthLayout>
    );
  }
  if (preview.error || !preview.data) {
    const gone = preview.error instanceof ApiError && preview.error.status === 410;
    return (
      <AuthLayout
        title={gone ? t.goneTitle : t.notFoundTitle}
        intro={gone ? (firm ? t.firmGoneText : t.goneText) : t.notFoundText}
      >
        <Link className="button-secondary" to="/connexion">
          {t.toLogin}
        </Link>
      </AuthLayout>
    );
  }

  const inv = preview.data;
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError(t.passwordRequired);
      return;
    }
    if (!inv.existingUser) {
      const parsed = PasswordSchema.safeParse(password);
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message);
        return;
      }
    }
    setError(undefined);
    accept.mutate();
  };
  const serverError =
    accept.error instanceof ApiError
      ? accept.error.message
      : accept.error
        ? fr.errors.generic
        : null;

  return (
    <AuthLayout
      title={t.title(inv.name)}
      intro={
        firm
          ? t.firmIntro(inv.invitedBy)
          : t.intro(inv.invitedBy, fr.dashboard.roles[inv.role as 'owner'].toLowerCase())
      }
    >
      <form className="form" onSubmit={onSubmit} noValidate>
        {serverError && <Alert>{serverError}</Alert>}
        <Field label={t.email} type="email" value={inv.email} readOnly />
        {!inv.existingUser && (
          <Field
            label={t.fullName}
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            autoFocus
          />
        )}
        <PasswordField
          label={inv.existingUser ? t.existingPassword : t.password}
          hint={inv.existingUser ? (firm ? t.firmExistingHint : t.existingHint) : undefined}
          autoComplete={inv.existingUser ? 'current-password' : 'new-password'}
          showStrength={!inv.existingUser}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={error}
          autoFocus={inv.existingUser}
        />
        <button type="submit" className="button-primary" disabled={accept.isPending}>
          {accept.isPending && <span className="spinner" aria-hidden="true" />}
          {accept.isPending ? t.submitting : t.submit(inv.name)}
        </button>
      </form>
    </AuthLayout>
  );
}
