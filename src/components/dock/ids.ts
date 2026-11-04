import type { PanelId } from '../../lib/panels';

/** DOM ids of a tab and of its panel (`aria-controls` / `aria-labelledby`). */
export const tabId = (panel: PanelId) => `dock-tab-${panel}`;
export const paneId = (panel: PanelId) => `dock-pane-${panel}`;
