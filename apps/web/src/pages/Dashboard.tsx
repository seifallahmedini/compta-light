import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { useMe } from '../auth/useMe';
import { fr } from '../i18n/fr';

interface Company {
  id: string;
  name: string;
  matriculeFiscal: string;
}

export function Dashboard() {
  const t = fr.dashboard;
  const me = useMe().data;
  const company = useQuery({ queryKey: ['company'], queryFn: () => api<Company>('/company') });

  return (
    <>
      <h1 className="page-title">{t.title}</h1>
      <dl className="facts">
        <div>
          <dt>{t.company}</dt>
          <dd>{company.data?.name ?? me?.tenant.name}</dd>
        </div>
        <div>
          <dt>{t.matricule}</dt>
          <dd className="num">{company.data?.matriculeFiscal ?? me?.tenant.matriculeFiscal}</dd>
        </div>
        <div>
          <dt>{t.role}</dt>
          <dd>{me ? t.roles[me.role] : null}</dd>
        </div>
      </dl>
      <p className="empty">{t.empty}</p>
    </>
  );
}
