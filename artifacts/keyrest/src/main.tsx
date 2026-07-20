import { createRoot } from 'react-dom/client';

import App from './App';
import { setAuthTokenGetter } from '@workspace/api-client-react';

import './index.css';

// Inside Telegram, initData identifies the user; the API verifies its
// signature and loads (or creates) that player's own account.
type TgWindow = Window & {
  Telegram?: { WebApp?: { initData?: string; ready?: () => void; expand?: () => void } };
};
const webApp = (window as TgWindow).Telegram?.WebApp;
if (webApp?.initData) {
  setAuthTokenGetter(() => webApp.initData ?? null);
  webApp.ready?.();
  webApp.expand?.();
}

createRoot(document.getElementById('root')!).render(<App />);
