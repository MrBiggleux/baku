// Windows of the .NET project and solution editing (issues #33, #34), loaded together on the
// first opening of one of them (App.tsx, `React.lazy`).
import '../../styles/dotnet.css';
import { ConfigurationManagerDialog } from './ConfigurationManagerDialog';
import { ProjectDependenciesDialog } from './ProjectDependenciesDialog';
import { ProjectPropertiesDialog } from './ProjectPropertiesDialog';
import { SolutionDialogs } from './SolutionDialogs';

export default function ProjectDialogs() {
  return (
    <>
      <ProjectPropertiesDialog />
      <SolutionDialogs />
      <ConfigurationManagerDialog />
      <ProjectDependenciesDialog />
    </>
  );
}
