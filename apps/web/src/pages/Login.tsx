import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { LoginInputSchema } from '@compta/domain';
import { api, ApiError } from '../api/client';
import { meQueryKey } from '../auth/useMe';
import { Alert } from '../components/Alert';
import { Field } from '../components/Field';
import { PasswordField } from '../components/PasswordField';
import { fr } from '../i18n/fr';
import { AuthLayout } from './AuthLayout';

type Errors = Partial<Record<'email' | 'password', string>>;
const LAST_EMAIL_KEY = 'compta-last-email';

function readLastEmail(): string {
  try {
    return localStorage.getItem(LAST_EMAIL_KEY) ?? '';
  } catch {
    return '';
  }
}

export function Login() {
  const t = fr.login;
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState(readLastEmail);
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});

  const login = useMutation({
    mutationFn: (body: { email: string; password: string }) =>
      api('/auth/login', { method: 'POST', body }),
    onSuccess: (_data, body) => {
      try {
        localStorage.setItem(LAST_EMAIL_KEY, body.email.trim());
      } catch {
        // Storage unavailable: only the convenience is lost.
      }
      queryClient.removeQueries({ queryKey: meQueryKey });
      const from = (location.state as { from?: string } | null)?.from ?? '/';
      navigate(from, { replace: true });
    },
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const next: Errors = {};
    if (!email.trim()) next.email = t.emailRequired;
    else {
      const parsed = LoginInputSchema.shape.email.safeParse(email);
      if (!parsed.success) next.email = parsed.error.issues[0]?.message;
    }
    if (!password) next.password = t.passwordRequired;
    setErrors(next);
    if (Object.keys(next).length === 0) login.mutate({ email, password });
  };

  const serverError =
    login.error instanceof ApiError ? login.error.message : login.error ? fr.errors.generic : null;

  return (
    <AuthLayout title={t.title} intro={t.intro}>
      <form onSubmit={onSubmit} noValidate className="form">
        {serverError && <Alert>{serverError}</Alert>}
        <Field
          label={t.email}
          type="email"
          autoComplete="email"
          autoFocus={!email}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={errors.email}
        />
        <PasswordField
          label={t.password}
          autoComplete="current-password"
          autoFocus={!!email}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.password}
        />
        <button type="submit" className="button-primary" disabled={login.isPending}>
          {login.isPending && <span className="spinner" aria-hidden="true" />}
          {login.isPending ? t.submitting : t.submit}
        </button>
      </form>
      <p className="auth-switch">
        {t.noAccount} <Link to="/inscription">{t.toSignup}</Link>
      </p>
    </AuthLayout>
  );
}
