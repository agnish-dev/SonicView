import { StrictMode, Component, Suspense, lazy, useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'

const App = lazy(() => import('./App.jsx'))
const SonicViewSite = lazy(() => import('./SonicViewSite.jsx'))

// Ensure APK WebView never serves a stale ServiceWorker-cached bundle across APK updates
if (typeof window !== 'undefined' && (window.AndroidAudio || window.Capacitor?.isNativePlatform?.())) {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations().then(async (regs) => {
      if (regs && regs.length > 0) {
        await Promise.all(regs.map((r) => r.unregister()));
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
        window.location.reload();
      }
    }).catch(() => {});
  }
}

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ color: 'red', padding: '20px', background: 'white', position: 'fixed', top: 0, left: 0, zIndex: 9999 }}>
          <h1>Something went wrong.</h1>
          <pre>{this.state.error && this.state.error.toString()}</pre>
          <pre>{this.state.error && this.state.error.stack}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}

function RootRouter() {
  const isNative = typeof window !== 'undefined' && Boolean(window.AndroidAudio || window.Capacitor?.isNativePlatform?.());
  const isAppPath = () => {
    if (typeof window === 'undefined') return false;
    return isNative || window.location.pathname.startsWith('/app') || window.location.hash === '#app';
  };

  const [showApp, setShowApp] = useState(isAppPath);

  useEffect(() => {
    const onPop = () => setShowApp(isAppPath());
    window.addEventListener('popstate', onPop);
    window.addEventListener('hashchange', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('hashchange', onPop);
    };
  }, []);

  const launchApp = () => {
    try {
      window.history.pushState({ sonicviewWebApp: true }, '', '/app');
    } catch {}
    setShowApp(true);
  };

  const closeWeb = () => {
    try {
      window.history.pushState({ sonicviewWebsite: true }, '', '/');
    } catch {}
    setShowApp(false);
  };

  return (
    <Suspense fallback={<div style={{ minHeight: '100vh', background: '#000' }} />}>
      {showApp ? <App onCloseWeb={closeWeb} /> : <SonicViewSite />}
    </Suspense>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <RootRouter />
    </ErrorBoundary>
  </StrictMode>,
)
