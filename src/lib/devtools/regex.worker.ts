// The regular expression tester's matching, off the UI thread (regexClient.ts stops it after a
// time limit: a catastrophic pattern costs a worker, never Baku's window).
import { runRegex } from './regex';

interface Request {
  id: number;
  pattern: string;
  flags: string;
  text: string;
  replacement?: string;
}

self.onmessage = (event: MessageEvent<Request>) => {
  const { id, pattern, flags, text, replacement } = event.data;
  try {
    self.postMessage({ id, result: runRegex(pattern, flags, text, replacement) });
  } catch (error) {
    self.postMessage({ id, error });
  }
};
