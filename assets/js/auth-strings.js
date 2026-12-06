/**
 * YMP Electric — texts of the login page (Greek / English), keys "auth.".
 * The two keys of the account menu on the tools page live in i18n.js.
 */
import { registerStrings } from './i18n.js?v=__BUILD__';

export const AUTH_STRINGS = {
  el: {
    'auth.page': 'Σύνδεση',
    'auth.tab.signin': 'Σύνδεση',
    'auth.tab.signup': 'Νέος λογαριασμός',
    'auth.title.signin': 'Σύνδεση στον λογαριασμό σου',
    'auth.title.signup': 'Δημιουργία λογαριασμού',
    'auth.title.reset': 'Νέος κωδικός',
    'auth.title.verify': 'Επιβεβαίωσε το email σου',
    'auth.google': 'Συνέχεια με Google',
    'auth.or': 'ή συνέχισε με',
    'auth.facebook': 'Συνέχεια με Facebook',
    'auth.email': 'Email',
    'auth.login': 'Email ή όνομα χρήστη',
    'auth.password': 'Κωδικός',
    'auth.password2': 'Επανάληψη κωδικού',
    'auth.show': 'Εμφάνιση κωδικού',
    'auth.submit.signin': 'Σύνδεση',
    'auth.submit.signup': 'Δημιουργία λογαριασμού',
    'auth.forgot': 'Ξέχασες τον κωδικό;',
    'auth.reset.submit': 'Αποστολή συνδέσμου',
    'auth.reset.sent': 'Αν υπάρχει λογαριασμός με το {email}, θα λάβεις email για να ορίσεις νέο κωδικό.',
    'auth.back': 'Πίσω στη σύνδεση',
    'auth.verify.sent': 'Στείλαμε σύνδεσμο επιβεβαίωσης στο',
    'auth.verify.spam': 'Δεν το βρίσκεις; Κοίτα και στα ανεπιθύμητα.',
    'auth.verify.continue': 'Συνέχεια',
    'auth.verify.resend': 'Αποστολή ξανά',
    'auth.verify.resent': 'Στάλθηκε νέο email.',
    'auth.verify.pending': 'Το email δεν έχει επιβεβαιωθεί ακόμα.',
    'auth.other': 'Σύνδεση με άλλο λογαριασμό',
    'auth.err.email': 'Γράψε ένα έγκυρο email.',
    'auth.err.login': 'Γράψε το email ή το όνομα χρήστη.',
    'auth.err.password': 'Γράψε τον κωδικό σου.',
    'auth.err.short': 'Τουλάχιστον 8 χαρακτήρες.',
    'auth.err.match': 'Οι κωδικοί δεν ταιριάζουν.',
    'auth.err.credentials': 'Λάθος email ή κωδικός.',
    'auth.err.key': 'Λάθος όνομα χρήστη ή κωδικός.',
    'auth.err.exists': 'Υπάρχει ήδη λογαριασμός με αυτό το email. Συνδέσου.',
    'auth.err.weak': 'Ο κωδικός είναι πολύ αδύναμος.',
    'auth.err.many': 'Πολλές προσπάθειες. Δοκίμασε ξανά σε λίγα λεπτά.',
    'auth.err.network': 'Δεν υπάρχει σύνδεση στο internet.',
    'auth.err.disabled': 'Ο λογαριασμός έχει απενεργοποιηθεί.',
    'auth.err.popup': 'Το παράθυρο της Google έκλεισε ή μπλοκαρίστηκε.',
    'auth.err.config': 'Αυτή η λειτουργία δεν είναι ακόμα διαθέσιμη.',
    'auth.err.generic': 'Κάτι πήγε στραβά. Δοκίμασε ξανά.',
  },
  en: {
    'auth.page': 'Sign in',
    'auth.tab.signin': 'Sign in',
    'auth.tab.signup': 'New account',
    'auth.title.signin': 'Sign in to your account',
    'auth.title.signup': 'Create your account',
    'auth.title.reset': 'New password',
    'auth.title.verify': 'Confirm your email',
    'auth.google': 'Continue with Google',
    'auth.or': 'or continue with',
    'auth.facebook': 'Continue with Facebook',
    'auth.email': 'Email',
    'auth.login': 'Email or username',
    'auth.password': 'Password',
    'auth.password2': 'Repeat password',
    'auth.show': 'Show password',
    'auth.submit.signin': 'Sign in',
    'auth.submit.signup': 'Create account',
    'auth.forgot': 'Forgot your password?',
    'auth.reset.submit': 'Send link',
    'auth.reset.sent': 'If an account exists for {email}, you will get an email to set a new password.',
    'auth.back': 'Back to sign in',
    'auth.verify.sent': 'We sent a confirmation link to',
    'auth.verify.spam': 'Can’t find it? Check your spam folder too.',
    'auth.verify.continue': 'Continue',
    'auth.verify.resend': 'Send again',
    'auth.verify.resent': 'A new email is on its way.',
    'auth.verify.pending': 'Your email is not confirmed yet.',
    'auth.other': 'Use another account',
    'auth.err.email': 'Enter a valid email.',
    'auth.err.login': 'Enter your email or username.',
    'auth.err.password': 'Enter your password.',
    'auth.err.short': 'At least 8 characters.',
    'auth.err.match': 'The passwords do not match.',
    'auth.err.credentials': 'Wrong email or password.',
    'auth.err.key': 'Wrong username or password.',
    'auth.err.exists': 'An account with this email already exists. Sign in instead.',
    'auth.err.weak': 'This password is too weak.',
    'auth.err.many': 'Too many attempts. Try again in a few minutes.',
    'auth.err.network': 'No internet connection.',
    'auth.err.disabled': 'This account has been disabled.',
    'auth.err.popup': 'The Google window was closed or blocked.',
    'auth.err.config': 'This option is not available yet.',
    'auth.err.generic': 'Something went wrong. Please try again.',
  },
};

registerStrings(AUTH_STRINGS);

/** Firebase error code → message key. */
export function errorKey(code) {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-login-credentials': return 'auth.err.credentials';
    case 'auth/email-already-in-use': return 'auth.err.exists';
    case 'auth/invalid-email': return 'auth.err.email';
    case 'auth/weak-password':
    case 'auth/password-does-not-meet-requirements': return 'auth.err.weak';
    case 'auth/too-many-requests': return 'auth.err.many';
    case 'auth/network-request-failed': return 'auth.err.network';
    case 'auth/user-disabled': return 'auth.err.disabled';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/popup-blocked': return 'auth.err.popup';
    case 'ymp/not-configured': return 'auth.err.config';
    default: return 'auth.err.generic';
  }
}
