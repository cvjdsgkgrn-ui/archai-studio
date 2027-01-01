import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App.js';
import { ErrorBoundary } from './components/ErrorBoundary.js';
import { applyUiPreferences } from './lib/theme.js';
import type { PublicSettings } from './lib/types.js';
import './styles.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 10 * 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

const rootNode = document.getElementById('root');
if (!rootNode) throw new Error('#root 不存在');
const root: HTMLElement = rootNode;

async function bootstrap(): Promise<void> {
  try {
    const res = await fetch('/api/v1/settings');
    if (res.ok) {
      const settings = (await res.json()) as PublicSettings;
      applyUiPreferences(settings?.ui);
      queryClient.setQueryData(['settings'], settings);
    } else {
      applyUiPreferences({ theme: 'light', density: 'comfortable', showGrid: true });
    }
  } catch {
    // 拉不到设置时保持默认米黄纸面主题
    applyUiPreferences({ theme: 'light', density: 'comfortable', showGrid: true });
  }

  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <ErrorBoundary>
          <App />
        </ErrorBoundary>
      </QueryClientProvider>
    </StrictMode>,
  );
}

void bootstrap();