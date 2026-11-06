// Demo engine: the run without debugging of the Contoso.Shop AppHost (demoAspireFiles.ts): its
// start-up lines (version, dashboard with its login token) while it keeps running. The API's
// process is among the demo processes (demoDebug.ts), so "Attach the debugger" finds it.
import { addDemoSimulation, demoLine, type DemoSimulation } from './demoProcess';

const GREEN = 2;
const info = (category: string, message: string) => [
  demoLine([{ text: 'info', fg: GREEN }, `: ${category}`], { level: 'INFO' }),
  demoLine([`      ${message}`], { level: 'INFO' }),
];

/** The AppHost run without debugging: it starts its resources and keeps running. */
function appHostRun(): DemoSimulation {
  const app = 'Aspire.Hosting.DistributedApplication[0]';
  return {
    steps: [
      {
        lines: [
          ...info(app, 'Aspire version: 9.5.1+0d1b1e3e7f6a4c2b9d0e8f7a6b5c4d3e2f1a0b9c'),
          ...info(app, 'Distributed application starting.'),
          ...info(
            app,
            'Application host directory is: /demo/contoso-shop/src/Contoso.Shop.AppHost',
          ),
        ],
        wait: 600,
      },
      {
        lines: [
          ...info(app, 'Now listening on: https://localhost:17037'),
          ...info(
            app,
            'Login to the dashboard at https://localhost:17037/login?t=8c1f4e2a9b7d6c3e',
          ),
        ],
        wait: 900,
      },
      {
        lines: info(app, 'Distributed application started. Press Ctrl+C to shut down.'),
        wait: 60_000,
      },
    ],
    exit: null,
  };
}

addDemoSimulation((spec) =>
  spec.args.some((a) => a.endsWith('Contoso.Shop.AppHost.dll')) ? appHostRun : null,
);
