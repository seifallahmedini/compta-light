/** French UI strings. Accounting terms follow docs/design.md (Voice). */
export const fr = {
  app: { name: 'Compta-light' },
  nav: {
    label: 'Navigation principale',
    dashboard: 'Tableau de bord',
    logout: 'Se déconnecter',
  },
  login: {
    title: 'Connexion',
    intro: 'Accédez à la comptabilité de votre société.',
    email: 'Adresse e-mail',
    password: 'Mot de passe',
    submit: 'Se connecter',
    submitting: 'Connexion…',
    emailRequired: 'Saisissez votre adresse e-mail',
    passwordRequired: 'Saisissez votre mot de passe',
    noAccount: 'Pas encore de compte ?',
    toSignup: 'Créer l’espace de votre société',
  },
  signup: {
    title: 'Créer l’espace de votre société',
    intro: 'Un espace par société. Vous pourrez inviter votre expert-comptable ensuite.',
    companyName: 'Raison sociale',
    matriculeFiscal: 'Matricule fiscal',
    matriculeHint: 'Tel qu’il figure sur votre carte d’identification fiscale.',
    fullName: 'Votre nom',
    optional: 'facultatif',
    email: 'Adresse e-mail',
    password: 'Mot de passe',
    passwordHint: '10 caractères minimum.',
    submit: 'Créer l’espace',
    submitting: 'Création…',
    haveAccount: 'Déjà un compte ?',
    toLogin: 'Se connecter',
  },
  dashboard: {
    title: 'Tableau de bord',
    company: 'Société',
    matricule: 'Matricule fiscal',
    role: 'Votre rôle',
    roles: { owner: 'Gérant', accountant: 'Expert-comptable' },
    empty:
      'Votre espace est prêt. Les écritures, le plan comptable et la TVA apparaîtront ici au fur et à mesure.',
  },
  errors: {
    generic: 'Une erreur est survenue. Réessayez dans un instant.',
  },
} as const;
