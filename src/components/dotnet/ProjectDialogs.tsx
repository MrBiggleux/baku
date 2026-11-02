// Windows of the .NET projects (issue #33), loaded on the first opening of one of them
// (App.tsx, `React.lazy`).
import '../../styles/dotnet.css';
import { ProjectPropertiesDialog } from './ProjectPropertiesDialog';

export default function ProjectDialogs() {
  return (
    <>
      <ProjectPropertiesDialog />
    </>
  );
}
