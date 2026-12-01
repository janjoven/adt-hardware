import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { watchShift } from './hooks/session';
import { announceUpdate } from './components/ui/UpdateBanner';
import './index.css';

const updateSW = registerSW({
  onNeedRefresh() {
    announceUpdate(() => void updateSW(true));
  },
  onOfflineReady() {
    console.info('[pwa] app ready to work offline');
  },
  onRegisteredSW(_url, registration) {
    // Terminals stay open all day: look for a new deployment every 15 minutes.
    if (registration) setInterval(() => void registration.update(), 15 * 60_000);
  },
});

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, refetchOnWindowFocus: true, retry: 1 },
  },
});

watchShift(queryClient);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </React.StrictMode>,
);
