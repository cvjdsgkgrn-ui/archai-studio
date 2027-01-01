export type Theme = 'auto' | 'light' | 'dark';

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

export function applyUiPreferences(ui?: {
  theme?: string;
  density?: string;
  showGrid?: boolean;
}): void {
  applyTheme((ui?.theme as Theme) || 'light');
  document.documentElement.dataset.density =
    ui?.density === 'compact' ? 'compact' : 'comfortable';
  document.documentElement.dataset.grid = ui?.showGrid === false ? 'off' : 'on';
}
