import React from 'react';
import { createRoot } from 'react-dom/client';
import ConnectedApp from './ConnectedApp.jsx';
import './styles.css';
import './v2.css';
import './admin-v204.css';
import './desktop-admin.css';
import './admin-redesign.css';
import './backup-admin.css';
import './commerce-v209.css';
import './launcher-embed.css';
import './chat-workspace.css';

if (new URLSearchParams(location.search).get('launcher') === '1' || /\bDLauncher\//.test(navigator.userAgent)) {
  document.documentElement.dataset.launcher = 'true';
}

// Older preview URLs now follow the same authenticated service path.
if (location.pathname === '/preview' || location.pathname.startsWith('/preview/')) {
  history.replaceState({}, '', location.pathname.slice(8) || '/');
}
try { localStorage.removeItem('deuterium-web-demo-v1'); } catch {}
createRoot(document.getElementById('root')).render(<ConnectedApp />);
