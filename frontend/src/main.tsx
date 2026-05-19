import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { AuthProvider } from './contexts/AuthContext';
import { installGlobalErrorReporter } from './lib/errorReporter';
import './styles/app.css';

// Install BEFORE React boots so any error inside the first render makes
// it to /api/errors. Idempotent + rate-limited (30 reports/session).
installGlobalErrorReporter();

const authEnabled = (window as any).__PLANTPAD_AUTH_ENABLED__ !== false;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AuthProvider authEnabled={authEnabled}>
      <App />
    </AuthProvider>
  </React.StrictMode>,
);
