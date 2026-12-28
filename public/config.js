// Runtime configuration — rendered by Caddy templates at serve time.
// Set BACKEND_URL and GIT_SYSTEM_USER in the container environment (e.g. via Helm
// values.backendUrl and values.gitSystemUser).
window.CAPP_BACKEND_URL = "{{env "BACKEND_URL"}}";
window.CAPP_GIT_SYSTEM_USER = "{{env "GIT_SYSTEM_USER"}}";
// Set STUDIO_URL (Helm values.studioUrl) to show the Studio section; empty hides it.
window.CAPP_STUDIO_URL = "{{env "STUDIO_URL"}}";
// Optional documentation links configured through Helm documentationLinks.
window.CAPP_DOCS_URLS = {
  capps: "{{env "CAPPS_DOCS_URL"}}",
  functions: "{{env "FUNCTIONS_DOCS_URL"}}",
  imageBuilds: "{{env "IMAGEBUILDS_DOCS_URL"}}",
  studio: "{{env "STUDIO_DOCS_URL"}}"
};
