// The Jira key of the branch in the commit message handed to Gitsune (issue #74): Jira links the
// commit to its issue (and smart commits read it) when the key is in the message.
import { branchJiraKey } from '@bestiaire/connectors';

/**
 * The commit message with the issue key of `branch` (`feature/SHOP-142-…`): unchanged when it
 * already names it, else with a `Refs: SHOP-142` footer (a Conventional Commits trailer).
 */
export function withIssueKey(message: string, branch: string | null | undefined): string {
  const key = branchJiraKey(branch ?? null);
  const text = message.trimEnd();
  if (!key || !text) return message;
  if (new RegExp(`(^|[^\\w-])${key}(?![\\w-])`, 'i').test(text)) return text;
  // A footer joins the trailers already there (`Closes #12`), after a blank line otherwise.
  const lines = text.split('\n');
  const last = lines[lines.length - 1];
  const trailer = /^[\w-]+(?: #|: )\S/.test(last) && lines.length > 1;
  return `${text}${trailer ? '\n' : '\n\n'}Refs: ${key}`;
}
