/**
 * YMP Electric — Firebase project settings (sign-in). A plain script, loaded in
 * <head> of index.html and login.html before auth-gate.js.
 *
 * While apiKey is empty, sign-in is OFF: the tools open for everyone, as before.
 * Filling in the project values turns it on.
 *
 * These values are public by design: Firebase identifies the project with them,
 * they are not passwords. Access is limited by the "Authorized domains" list in
 * Firebase Console → Authentication → Settings.
 *
 * requireVerifiedEmail: accounts made with email + password must open the
 * confirmation link we email them before they can use the tools. Google
 * accounts are already verified.
 */
window.YMP_FIREBASE = {
  config: {
    apiKey: '',
    authDomain: '',
    projectId: '',
    appId: '',
  },
  requireVerifiedEmail: true,
};
