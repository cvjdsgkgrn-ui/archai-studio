import { AuthDialog } from './components/AuthDialog.js';
import { CommandPalette } from './components/CommandPalette.js';
import { Layout } from './components/Layout.js';
import { WorkspaceUiProvider } from './components/Notifications.js';
import { ShortcutsDialog } from './components/ShortcutsDialog.js';
import { useRoute } from './lib/use-route.js';
import { AgentView } from './views/AgentView.js';
import { ProjectView } from './views/ProjectView.js';
import { ProjectsView } from './views/ProjectsView.js';
import { SettingsView } from './views/SettingsView.js';

export function App() {
  const route = useRoute();

  return (
    <WorkspaceUiProvider>
      <Layout route={route}>
        {route.name === 'projects' ? <ProjectsView /> : null}
        {route.name === 'settings' ? <SettingsView section={route.section} /> : null}
        {route.name === 'agent' ? <AgentView projectId={route.projectId} /> : null}
        {route.name === 'project' ? <ProjectView projectId={route.projectId} stage={route.stage} /> : null}
      </Layout>
      <AuthDialog />
      <CommandPalette route={route} />
      <ShortcutsDialog />
    </WorkspaceUiProvider>
  );
}
