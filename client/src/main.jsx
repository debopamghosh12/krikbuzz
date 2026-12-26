import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import '@fontsource/big-shoulders-display/latin-900.css';
import './styles.css';

// Makes the page work offline, see public/sw.js. Not while developing.
if (import.meta.env.PROD) navigator.serviceWorker?.register('/sw.js').catch(() => {});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
