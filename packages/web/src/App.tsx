import { lazy, Suspense } from 'react';
import { AuthDialog } from './components/AuthDialog.js';
import { CommandPalette } from './components/CommandPalette.js';
import { Layout } from './components/Layout.js';
import { WorkspaceUiProvider } from './components/Notifications.js';
import { ShortcutsDialog } from './components/ShortcutsDialog.js';
import { ViewFallback } from './components/ViewFallback.js';
import { useRoute } from './lib/use-route.js';
import { ProjectView } from './views/ProjectView.js';
import { ProjectsView } from './views/ProjectsView.js';

const SettingsView = lazy(() =>
  import('./views/SettingsView.js').then((m) => ({ default: m.SettingsView })),
);
const AgentView = lazy(() =>
  import('./views/AgentView.js').then((m) => ({ default: m.AgentView })),
);

export function App() {
  const route = useRoute();

  return (
    <WorkspaceUiProvider>
      <Layout route={route}>
        <Suspense fallback={<ViewFallback label="正在加载视图…" />}>
          {route.name === 'projects' ? <ProjectsView /> : null}
          {route.name === 'settings' ? <SettingsView section={route.section} /> : null}
          {route.name === 'agent' ? <AgentView projectId={route.projectId} /> : null}
          {route.name === 'project' ? (
            <ProjectView projectId={route.projectId} stage={route.stage} />
          ) : null}
        </Suspense>
      </Layout>
      <AuthDialog />
      <CommandPalette route={route} />
      <ShortcutsDialog />
    </WorkspaceUiProvider>
  );
}
