import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { AuthProvider } from './contexts/AuthContext';
import './styles/app.css';

const authEnabled = (window as any).__PLANTPAD_AUTH_ENABLED__ !== false;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AuthProvider authEnabled={authEnabled}>
      <App />
    </AuthProvider>
  </React.StrictMode>,
);
