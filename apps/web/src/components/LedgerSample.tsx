/**
 * A real, balanced sales entry typeset as a ledger: the product's job shown in its own language.
 * Decorative on the sign-in screens (the form is the content), so it's hidden from assistive tech.
 */
const LINES = [
  { account: '411', label: 'Clients', debit: '1 190,000', credit: '' },
  { account: '705', label: 'Études et prestations de services', debit: '', credit: '1 000,000' },
  { account: '43671', label: 'TVA collectée 19 %', debit: '', credit: '190,000' },
];

export function LedgerSample() {
  return (
    <figure className="ledger-sample" aria-hidden="true">
      <figcaption>
        <span>Journal des ventes</span>
        <span className="num">VT-2026-0142</span>
      </figcaption>
      <p className="ledger-sample-label">Facture TC-2026-014, Société Méditerranée Conseil</p>
      <table>
        <thead>
          <tr>
            <th>Compte</th>
            <th>Libellé</th>
            <th className="amount">Débit</th>
            <th className="amount">Crédit</th>
          </tr>
        </thead>
        <tbody>
          {LINES.map((l) => (
            <tr key={l.account}>
              <td className="num">{l.account}</td>
              <td>{l.label}</td>
              <td className="amount num">{l.debit}</td>
              <td className="amount num">{l.credit}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={2}>Équilibrée</td>
            <td className="amount num total">1 190,000</td>
            <td className="amount num total">1 190,000</td>
          </tr>
        </tfoot>
      </table>
    </figure>
  );
}
