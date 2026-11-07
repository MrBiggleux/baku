// Demo engine of the WF3 migration assistant (ADR 0020, WF-M1): `wf3Read` without .NET. The
// simulated WF3 project of the demo comes with the reader's real output on the corpus
// (examples/wf3); until then, a project without workflows.
import type { Wf3ReadResult } from '../wf3/types';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function demoWf3Read(project: string): Promise<Wf3ReadResult> {
  await sleep(300);
  return {
    formatVersion: 1,
    project,
    workflows: [],
    customActivities: [],
    problems: [],
    durationMs: 300,
  };
}
