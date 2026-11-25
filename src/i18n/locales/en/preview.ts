import type { Messages } from '../../index';

/** Live component preview (React, Angular, AngularJS, Blazor). */
export const preview: Messages['preview'] = {
  title: 'Preview',
  group: 'Preview',
  command: 'Preview: show the component preview',
  noWorkspace: 'Open a project to preview its components.',
  empty: 'No component to preview',
  emptyHint:
    'Open a React (.tsx, .jsx), standalone Angular (.component.ts), AngularJS (.component.js) or Blazor (.razor) component: it is rendered here by the project’s toolchain, as in the application.',
  frameworks: {
    react: 'React',
    angular: 'Angular',
    angularjs: 'AngularJS',
    blazor: 'Blazor',
    null: '',
  },
  component: 'Component',
  start: 'Show',
  stop: 'Stop',
  reload: 'Reload the preview',
  openBrowser: 'Open in the browser',
  device: 'Width',
  devices: {
    fill: 'Free',
    phone: 'Phone (375 px)',
    tablet: 'Tablet (768 px)',
    desktop: 'Desktop (1280 px)',
  },
  background: 'Background',
  backgrounds: { light: 'Light', dark: 'Dark', checker: 'Checker' },
  starting: 'Starting Vite…',
  startingBlazor: 'Building and starting (dotnet watch)…',
  idle: '“Show” renders {name} with the project’s Vite. Saved changes apply at once.',
  idleBlazor:
    '“Show” renders {name} in a small Blazor application that references its project, run by dotnet watch: saved changes apply by hot reload. An EventCallback whose value is "action" lists its calls.',
  frame: 'Preview of {name}',
  props: 'Props (JSON)',
  live: 'Live',
  liveTip: 'Apply the props while typing',
  apply: 'Apply',
  actionHint: 'An "action" value becomes a function whose calls are listed on the right.',
  actions: 'Actions',
  noAction: 'No call yet.',
  clear: 'Clear',
};
