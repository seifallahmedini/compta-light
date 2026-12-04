import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { LoginInputSchema } from '@compta/domain';
import { api, ApiError } from '../api/client';
import { meQueryKey } from '../auth/useMe';
import { Field } from '../components/Field';
import { fr } from '../i18n/fr';
import { AuthLayout } from './AuthLayout';

type Errors = Partial<Record<'email' | 'password', string>>;

export function Login() {
  const t = fr.login;
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});

  const login = useMutation({
    mutationFn: (body: { email: string; password: string }) =>
      api('/auth/login', { method: 'POST', body }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: meQueryKey });
      const from = (location.state as { from?: string } | null)?.from ?? '/';
      navigate(from, { replace: true });
    },
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const next: Errors = {};
    if (!email.trim()) next.email = t.emailRequired;
    if (!password) next.password = t.passwordRequired;
    if (!next.email) {
      const parsed = LoginInputSchema.shape.email.safeParse(email);
      if (!parsed.success) next.email = parsed.error.issues[0]?.message;
    }
    setErrors(next);
    if (Object.keys(next).length === 0) login.mutate({ email, password });
  };

  const serverError =
    login.error instanceof ApiError ? login.error.message : login.error ? fr.errors.generic : null;

  return (
    <AuthLayout title={t.title} intro={t.intro}>
      <form onSubmit={onSubmit} noValidate className="form">
        <Field
          label={t.email}
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={errors.email}
        />
        <Field
          label={t.password}
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.password}
        />
        {serverError && (
          <p role="alert" className="form-error">
            {serverError}
          </p>
        )}
        <button type="submit" className="button-primary" disabled={login.isPending}>
          {login.isPending ? t.submitting : t.submit}
        </button>
      </form>
      <p className="auth-switch">
        {t.noAccount} <Link to="/inscription">{t.toSignup}</Link>
      </p>
    </AuthLayout>
  );
}
