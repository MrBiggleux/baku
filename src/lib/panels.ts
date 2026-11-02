import { dockGroup, type Docking } from './docking';

/**
 * Tool panels of Baku and their default place (the docking model itself, `lib/docking.ts`, knows
 * no panel). Adding a panel: its id here, its place in `DEFAULT_DOCKING`, then its entry in
 * `components/dock/panels.tsx` (title, icon, component) and its title in the `dock` locale zone.
 */
export const PANEL_IDS = [
  'explorer',
  'search',
  'outline',
  'output',
  'errors',
  'terminal',
  'tasks',
] as const;
export type PanelId = (typeof PANEL_IDS)[number];

export const isPanelId = (value: unknown): value is PanelId =>
  typeof value === 'string' && (PANEL_IDS as readonly string[]).includes(value);

export const DEFAULT_DOCKING: Docking<PanelId> = {
  zones: {
    left: [dockGroup('left', ['explorer', 'search'])],
    right: [dockGroup('right', ['outline'])],
    bottom: [dockGroup('bottom', ['output', 'errors', 'terminal', 'tasks'])],
    footer: [],
  },
  // Outline: closed until it is asked for (the right zone stays hidden).
  hidden: ['outline'],
  collapsed: [],
};
