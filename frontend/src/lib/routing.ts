// The staff app is the site root in production and in the Vite dev server,
// so the address bar is the host and port (http://sp.hostel:8000/).
export const ROUTER_BASENAME = "/"

// Prefix an in-app path with the basename for a full-page navigation
// (window.location), which the router's own navigate() would otherwise add.
export function toFullPath(path: string): string {
  const base = ROUTER_BASENAME === "/" ? "" : ROUTER_BASENAME
  return base + (path.startsWith("/") ? path : "/" + path)
}
