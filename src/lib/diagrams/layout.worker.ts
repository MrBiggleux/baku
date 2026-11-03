// Layout worker of the diagrams (issue #54): dagre runs here, never on the UI thread. One
// message per layout (`{ id, input }`), answered with `{ id, result }` or `{ id, error }`; the
// client (layoutClient.ts) ignores the answers of the layouts it no longer waits for.
import { layoutGraph, type LayoutInput } from './layout';

self.onmessage = (event: MessageEvent<{ id: number; input: LayoutInput }>) => {
  const { id, input } = event.data;
  try {
    self.postMessage({ id, result: layoutGraph(input) });
  } catch (error) {
    self.postMessage({ id, error: String(error) });
  }
};
