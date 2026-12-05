import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState, type FormEvent } from 'react';
import {
  formatMf,
  normalizeMf,
  TAX_RATES,
  validateMf,
  type Partner,
  type PartnerKind,
} from '@compta/domain';
import { ApiError } from '../../api/client';
import { AccountPicker } from '../../components/AccountPicker';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';
import { Icon } from '../../components/Icon';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { accountsQueryKey, fetchAccounts } from '../chart/queries';
import { createPartner, partnersQueryKey, updatePartner } from './queries';

const RS_RATES = TAX_RATES.filter((r) => r.kind === 'RS' && r.validTo === null);
const MF_ERRORS = {
  MF_FORMAT:
    'Matricule fiscal invalide : 7 chiffres, une lettre, le code TVA, la catégorie, puis 000',
  MF_ESTABLISHMENT: 'Établissement secondaire : catégorie E et numéro différent de 000',
} as const;

/** Create or edit a customer or supplier. */
export function PartnerDialog({
  partner,
  defaultKind = 'client',
  initialName = '',
  onClose,
  onSaved,
}: {
  partner?: Partner;
  defaultKind?: PartnerKind;
  initialName?: string;
  onClose: () => void;
  onSaved?: (partner: Partner) => void;
}) {
  const t = fr.partners;
  const titleId = useId();
  const kindName = useId();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<PartnerKind>(partner?.kind ?? defaultKind);
  const [name, setName] = useState(partner?.name ?? initialName);
  const [mf, setMf] = useState(partner?.matriculeFiscal ? formatMf(partner.matriculeFiscal) : '');
  const [address, setAddress] = useState(partner?.address ?? '');
  const [rsCode, setRsCode] = useState(partner?.rsCode ?? '');
  const [isArchived, setArchived] = useState(partner?.isArchived ?? false);
  const [defaultAccountId, setDefaultAccountId] = useState<string | null>(
    partner?.defaultAccountId ?? null,
  );
  const accounts = useQuery({ queryKey: accountsQueryKey, queryFn: fetchAccounts });
  const [errors, setErrors] = useState<{ name?: string; mf?: string }>({});

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        kind,
        name: name.trim(),
        matriculeFiscal: mf.trim() || null,
        address: address.trim() || null,
        rsCode: kind === 'client' ? null : rsCode || null,
        defaultAccountId: kind === 'client' ? null : defaultAccountId,
        isArchived,
      };
      return partner ? updatePartner(partner.id, body) : createPartner(body);
    },
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: partnersQueryKey });
      toast(partner ? t.saved(saved.name) : t.created(saved.name));
      onSaved?.(saved);
      onClose();
    },
  });

  const normalized = mf.trim() ? normalizeMf(mf) : null;
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (name.trim().length < 2) next.name = t.nameRequired;
    const mfError = mf.trim() ? validateMf(mf) : null;
    if (mfError) next.mf = MF_ERRORS[mfError];
    setErrors(next);
    if (!next.name && !next.mf) save.mutate();
  };

  const serverError =
    save.error instanceof ApiError ? save.error.message : save.error ? fr.errors.generic : null;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-wide" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal-head">
          <h2 id={titleId}>{partner ? t.dialogEdit : t.dialogNew}</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label={t.cancel}>
            <Icon name="x" size={18} />
          </button>
        </div>
        <form className="form" onSubmit={onSubmit} noValidate>
          {serverError && <Alert>{serverError}</Alert>}
          <fieldset className="field segmented-field">
            <legend>{t.kind}</legend>
            <div className="segmented" role="radiogroup">
              {(['client', 'supplier', 'both'] as const).map((k) => (
                <label key={k} className="segment">
                  <input
                    type="radio"
                    name={kindName}
                    value={k}
                    checked={kind === k}
                    onChange={() => setKind(k)}
                  />
                  <span>{t.kinds[k]}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <Field
            label={t.name}
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={errors.name}
            autoFocus
          />
          <Field
            label={t.mf}
            optionalLabel={t.optional}
            className="num"
            value={mf}
            onChange={(e) => setMf(e.target.value)}
            onBlur={() => normalized && setMf(formatMf(normalized))}
            hint={normalized && !validateMf(mf) ? t.mfSaved(formatMf(normalized)) : t.mfHint}
            error={errors.mf}
            autoComplete="off"
            spellCheck={false}
          />
          <Field
            label={t.address}
            optionalLabel={t.optional}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
          {kind !== 'client' && (
            <div className="field">
              <label htmlFor={`${titleId}-rs`}>{t.rs}</label>
              <select
                id={`${titleId}-rs`}
                className="select"
                value={rsCode}
                onChange={(e) => setRsCode(e.target.value)}
                aria-describedby={`${titleId}-rs-hint`}
              >
                <option value="">{t.rsNone}</option>
                {RS_RATES.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.label}
                  </option>
                ))}
              </select>
              <p id={`${titleId}-rs-hint`} className="field-hint">
                {t.rsHint}
              </p>
            </div>
          )}
          {kind !== 'client' && (
            <div className="field">
              <span className="field-label">{t.account}</span>
              <div className="report-picker">
                <AccountPicker
                  accounts={(accounts.data ?? []).filter(
                    (a) => a.code.startsWith('6') || a.code.startsWith('2'),
                  )}
                  value={defaultAccountId}
                  onChange={setDefaultAccountId}
                  label={t.account}
                  placeholder={t.accountPlaceholder}
                />
              </div>
              <p className="field-hint">{t.accountHint}</p>
            </div>
          )}
          {partner && (
            <label className="checkbox">
              <input
                type="checkbox"
                checked={isArchived}
                onChange={(e) => setArchived(e.target.checked)}
              />
              {t.archived}
            </label>
          )}
          <div className="modal-actions">
            <button type="button" className="button-secondary" onClick={onClose}>
              {t.cancel}
            </button>
            <button type="submit" className="button-primary" disabled={save.isPending}>
              {save.isPending && <span className="spinner" aria-hidden="true" />}
              {save.isPending ? t.saving : partner ? t.save : t.create}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
