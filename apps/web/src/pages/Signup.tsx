import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { SignupInputSchema, type SignupInput } from '@compta/domain';
import { api, ApiError } from '../api/client';
import { meQueryKey } from '../auth/useMe';
import { Alert } from '../components/Alert';
import { Field } from '../components/Field';
import { PasswordField } from '../components/PasswordField';
import { fr } from '../i18n/fr';
import { AuthLayout } from './AuthLayout';

type FormState = Record<
  'companyName' | 'matriculeFiscal' | 'fullName' | 'email' | 'password',
  string
>;
type Errors = Partial<Record<keyof FormState, string>>;

export function Signup() {
  const t = fr.signup;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<FormState>({
    companyName: '',
    matriculeFiscal: '',
    fullName: '',
    email: '',
    password: '',
  });
  const [errors, setErrors] = useState<Errors>({});

  const signup = useMutation({
    mutationFn: (body: SignupInput) => api('/auth/signup', { method: 'POST', body }),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: meQueryKey });
      navigate('/', { replace: true });
    },
  });

  const set = (key: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = SignupInputSchema.safeParse({ ...form, fullName: form.fullName || undefined });
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof FormState;
        next[key] ??= issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    signup.mutate(parsed.data);
  };

  const serverError =
    signup.error instanceof ApiError
      ? signup.error.message
      : signup.error
        ? fr.errors.generic
        : null;

  return (
    <AuthLayout title={t.title} intro={t.intro}>
      <form onSubmit={onSubmit} noValidate className="form">
        {serverError && <Alert>{serverError}</Alert>}
        <fieldset className="form-section">
          <legend>{t.companySection}</legend>
          <Field
            label={t.companyName}
            placeholder={t.companyPlaceholder}
            value={form.companyName}
            onChange={set('companyName')}
            error={errors.companyName}
            autoComplete="organization"
            autoFocus
          />
          <Field
            label={t.matriculeFiscal}
            placeholder={t.matriculePlaceholder}
            hint={t.matriculeHint}
            value={form.matriculeFiscal}
            onChange={set('matriculeFiscal')}
            error={errors.matriculeFiscal}
            spellCheck={false}
          />
        </fieldset>
        <fieldset className="form-section">
          <legend>{t.accountSection}</legend>
          <Field
            label={t.fullName}
            optionalLabel={t.optional}
            value={form.fullName}
            onChange={set('fullName')}
            error={errors.fullName}
            autoComplete="name"
          />
          <Field
            label={t.email}
            type="email"
            value={form.email}
            onChange={set('email')}
            error={errors.email}
            autoComplete="email"
          />
          <PasswordField
            label={t.password}
            hint={t.passwordHint}
            value={form.password}
            onChange={set('password')}
            error={errors.password}
            autoComplete="new-password"
            showStrength
          />
        </fieldset>
        <button type="submit" className="button-primary" disabled={signup.isPending}>
          {signup.isPending && <span className="spinner" aria-hidden="true" />}
          {signup.isPending ? t.submitting : t.submit}
        </button>
      </form>
      <p className="auth-switch">
        {t.haveAccount} <Link to="/connexion">{t.toLogin}</Link>
      </p>
    </AuthLayout>
  );
}
