// Both the public home and dashboard can receive Netlify's URL fragments.
// Use replace so credentials stay out of network requests and navigation history.
function forwardIdentityReturn() {
  if (
    /(?:^#|&)(?:confirmation_token|recovery_token|access_token|error|error_description)=/.test(
      location.hash,
    )
  ) {
    location.replace("/login?callback=1" + location.hash);
  } else if (location.pathname === "/" && location.hash === "#reminders") {
    location.replace("/login#reminders");
  }
}
addEventListener("hashchange", forwardIdentityReturn);
forwardIdentityReturn();
