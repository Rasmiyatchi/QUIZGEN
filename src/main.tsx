import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { startTma } from './tma/sdk';
import './index.css';

async function start() {
  // Mini App'ni Telegram'siz ko'rish: ?tma=mock. Build paytida shart `false` bo'ladi va fayl productionga kirmaydi.
  if (import.meta.env.DEV) await (await import('./dev/tma-mock')).installMock();
  startTma();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

// Telegram ichida avval uning SDK si yuklanadi (index.html). Oddiy brauzerda kutilmaydi.
const sdk = (window as { telegramSdk?: Promise<unknown> }).telegramSdk;
if (sdk) sdk.then(start); else start();
