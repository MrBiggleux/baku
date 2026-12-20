// Ports released around an upload (ADR 0019, section 3.3): the boards store asks the Serial
// Monitor, when it is loaded, to close what it has open on the upload port, then to open it
// again (on the port the board came back on). A registry rather than an import, so that the
// monitor's store stays out of the start-up path: nothing is registered before it loads.

/** Closes the monitors on `port`; the returned function opens them again (on `next`). */
export type PortReleaser = (port: string) => Promise<(next?: string) => void>;

let releaser: PortReleaser | null = null;

export function setPortReleaser(next: PortReleaser) {
  releaser = next;
}

/** Releases `port` for an upload; call the result once it is done. */
export async function releasePort(port: string): Promise<(next?: string) => void> {
  return releaser ? releaser(port) : () => {};
}
