import { Layout } from './components/Layout.js';
import { useRoute } from './lib/use-route.js';
import { ProjectsView } from './views/ProjectsView.js';
import { ProjectView } from './views/ProjectView.js';
import { SettingsView } from './views/SettingsView.js';
import { AgentView } from './views/AgentView.js';

export function App() {
  const route = useRoute();

  return (
    <Layout route={route}>
      {route.name === 'projects' ? <ProjectsView /> : null}
      {route.name === 'settings' ? <SettingsView /> : null}
      {route.name === 'agent' ? <AgentView projectId={route.projectId} /> : null}
      {route.name === 'project' ? <ProjectView projectId={route.projectId} stage={route.stage} /> : null}
    </Layout>
  );
}
