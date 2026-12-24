import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

function start() {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

// Telegram ichida avval uning SDK si yuklanadi (index.html). Oddiy brauzerda kutilmaydi.
const sdk = (window as { telegramSdk?: Promise<unknown> }).telegramSdk;
if (sdk) sdk.then(start); else start();
