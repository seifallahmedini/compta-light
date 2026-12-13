import { Route, Routes } from 'react-router';
import { DocumentsPage } from './pages/owner/DocumentsPage';
import { HomeIndex } from './pages/owner/HomeIndex';
import { MonthsPage } from './pages/owner/MonthsPage';
import { MonthPage } from './pages/owner/MonthPage';
import { TaxForecastPage } from './pages/owner/TaxForecastPage';
import { AccountantPage } from './pages/owner/AccountantPage';
import { RequireAuth } from './auth/RequireAuth';
import { RequireCompany } from './auth/RequireCompany';
import { PortfolioPage } from './pages/firm/PortfolioPage';
import { TeamPage } from './pages/firm/TeamPage';
import { OpeningBalancesPage } from './pages/OpeningBalancesPage';
import { Shell } from './layout/Shell';
import { ChartOfAccounts } from './pages/chart/ChartOfAccounts';
import { BankPage } from './pages/bank/BankPage';
import { PartnersPage } from './pages/partners/PartnersPage';
import { GeneralLedgerPage } from './pages/reports/GeneralLedgerPage';
import { JournalPage } from './pages/reports/JournalPage';
import { TrialBalancePage } from './pages/reports/TrialBalancePage';
import { EntriesList } from './pages/entries/EntriesList';
import { EntryPage, NewEntryPage } from './pages/entries/EntryPage';
import { QuickEntryPage } from './pages/entries/QuickEntryPage';
import { ImportInvoicesPage } from './pages/imports/ImportInvoicesPage';
import { FiscalYears } from './pages/fiscal/FiscalYears';
import { DeclarationPage } from './pages/tax/DeclarationPage';
import { InvitationPage } from './pages/InvitationPage';
import { Login } from './pages/Login';
import { MembersPage } from './pages/members/MembersPage';
import { HistoryPage } from './pages/history/HistoryPage';
import { Signup } from './pages/Signup';
import { NotFoundPage } from './components/Loading';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/connexion" element={<Login />} />
      <Route path="/inscription" element={<Signup />} />
      <Route path="/invitation/:token" element={<InvitationPage />} />
      <Route path="/invitation-cabinet/:token" element={<InvitationPage firm />} />
      <Route
        element={
          <RequireAuth>
            <Shell />
          </RequireAuth>
        }
      >
        <Route path="cabinet" element={<PortfolioPage />} />
        <Route path="cabinet/equipe" element={<TeamPage />} />
        <Route element={<RequireCompany />}>
          <Route index element={<HomeIndex />} />
          <Route path="ecritures" element={<EntriesList />} />
          <Route path="ecritures/nouvelle" element={<NewEntryPage />} />
          <Route path="ecritures/facture" element={<QuickEntryPage />} />
          <Route path="ecritures/import" element={<ImportInvoicesPage />} />
          <Route path="ecritures/:id" element={<EntryPage />} />
          <Route path="declaration" element={<DeclarationPage />} />
          <Route path="etats/balance" element={<TrialBalancePage />} />
          <Route path="etats/grand-livre" element={<GeneralLedgerPage />} />
          <Route path="etats/journaux" element={<JournalPage />} />
          <Route path="tiers" element={<PartnersPage />} />
          <Route path="banque" element={<BankPage />} />
          <Route path="plan-comptable" element={<ChartOfAccounts />} />
          <Route path="exercices" element={<FiscalYears />} />
          <Route path="membres" element={<MembersPage />} />
          <Route path="historique" element={<HistoryPage />} />
          <Route path="ouverture" element={<OpeningBalancesPage />} />
          <Route path="gerant/documents" element={<DocumentsPage />} />
          <Route path="gerant/mois" element={<MonthsPage />} />
          <Route path="gerant/mois/:month" element={<MonthPage />} />
          <Route path="gerant/impots" element={<TaxForecastPage />} />
          <Route path="gerant/comptable" element={<AccountantPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
