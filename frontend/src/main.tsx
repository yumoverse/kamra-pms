import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { BrowserRouter } from "react-router-dom"
import "./index.css"
import App from "./App"
import { initTheme } from "./lib/theme"
import { initLang } from "./lib/dir"
import { AuthProvider } from "./lib/auth"
import { getSiteInfo } from "./lib/siteInfo"
import { CashierAuthProvider } from "./lib/cashierAuth"
import { ROUTER_BASENAME } from "./lib/routing"

initTheme()
// Tab icon follows the hotel logo from Website Settings (Spuds and Bunks
// on this site). Falls back to the Kamra mark when no logo is set.
void getSiteInfo()

// Offline (#228): the service worker keeps the app shell and built files
// (kamra/www/kamra-sw.min.js). It is registered at the site root. An older
// install may still be scoped to /kamra; drop that registration.
function registerServiceWorker() {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return
  const dropOldScope = navigator.serviceWorker.getRegistrations()
    .then((regs) => Promise.all(
      regs
        .filter((reg) => /\/kamra\/?$/.test(reg.scope))
        .map((reg) => reg.unregister()),
    ))
    .catch(() => undefined)
  void dropOldScope.finally(() => {
    navigator.serviceWorker.register("/kamra-sw.min.js", { scope: "/" })
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => {
        const loaded = performance.getEntriesByType("resource").map((e) => e.name)
        reg.active?.postMessage({ cache: loaded })
      })
      .catch(() => undefined) // offline support is a bonus, never a blocker
  })
}
registerServiceWorker()

function mount() {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <BrowserRouter basename={ROUTER_BASENAME}>
        <AuthProvider>
          <CashierAuthProvider>
            <App />
          </CashierAuthProvider>
        </AuthProvider>
      </BrowserRouter>
    </StrictMode>,
  )
}

// Wait for the active locale chunk so the first paint is already
// translated; English skips the network round-trip.
void initLang().then(mount)
