import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App.js';
import { ErrorBoundary } from './components/ErrorBoundary.js';
import './styles.css';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 10_000, retry: 1 } },
});

const rootNode = document.getElementById('root');
if (!rootNode) throw new Error('#root 不存在');
const root: HTMLElement = rootNode;

type Theme = 'auto' | 'light' | 'dark';

const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)';
let systemThemeMedia: MediaQueryList | null = null;
let systemThemeListener: ((event: MediaQueryListEvent) => void) | null = null;

function setDocumentTheme(isDark: boolean): void {
  if (isDark) {
    document.documentElement.dataset.theme = 'dark';
  } else {
    delete document.documentElement.dataset.theme;
  }
}

function detachSystemThemeListener(): void {
  if (systemThemeMedia && systemThemeListener) {
    systemThemeMedia.removeEventListener('change', systemThemeListener);
  }
  systemThemeMedia = null;
  systemThemeListener = null;
}

export function applyTheme(theme: Theme): void {
  detachSystemThemeListener();

  if (theme === 'dark') {
    setDocumentTheme(true);
    return;
  }
  if (theme === 'light') {
    setDocumentTheme(false);
    return;
  }

  if (typeof window.matchMedia !== 'function') {
    setDocumentTheme(false);
    return;
  }

  const media = window.matchMedia(DARK_MEDIA_QUERY);
  setDocumentTheme(media.matches);
  systemThemeMedia = media;
  systemThemeListener = (event) => setDocumentTheme(event.matches);
  media.addEventListener('change', systemThemeListener);
}

async function bootstrap(): Promise<void> {
  try {
    const res = await fetch('/api/v1/settings');
    if (res.ok) {
      const settings = (await res.json()) as { ui?: { theme?: Theme } };
      applyTheme(settings?.ui?.theme ?? 'auto');
    } else {
      applyTheme('auto');
    }
  } catch {
    // 拉不到设置就按系统深浅走
    applyTheme('auto');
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