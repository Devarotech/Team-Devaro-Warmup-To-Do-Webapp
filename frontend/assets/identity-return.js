// Netlify returns email links to the site root. A signed-in visitor normally
// lands on the dashboard. Keep the secret in the fragment until login consumes it.
if (/(?:^#|&)(?:confirmation_token|recovery_token|access_token)=/.test(location.hash)) {
  location.replace("/login?callback=1" + location.hash);
}
