// HTTPS development certificate, asked for before a .NET application that needs it starts (F5,
// Ctrl+F5, the profiler: all go through `dotnetConfig` of store/debug.ts), as Visual Studio does.
// `dotnet dev-certs https --trust` runs in the Output panel; the system then asks for the user's
// agreement itself (password on macOS, a warning on Windows). The program starts whatever the
// answer: Baku never blocks a launch for it.
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { askConfirm } from '../lib/confirm';
import {
  certificateArgs,
  certificateOffer,
  configuresCertificate,
  needsDevCertificate,
} from '../lib/debug/devCertificate';
import { currentPlatform } from '../lib/prerequisites';
import type { ExitInfo } from '../lib/types';
import { useDotnet } from './dotnet';
import { useOutput } from './output';
import { notify } from './toasts';

const CHANNEL = 'dev-certs';

/** Nothing more to ask until Baku restarts: the certificate is fine, or the user said no. */
let settled = false;
/** The question being asked: the members of a compound configuration start together. */
let asking: Promise<void> | null = null;

/** Has the project its own certificate in its settings? */
async function hasOwnCertificate(folder: string) {
  const files = await Promise.all(
    ['appsettings.json', 'appsettings.Development.json'].map((name) =>
      backend
        .readFile(folder, name)
        .then((file) => file.text)
        .catch(() => ''),
    ),
  );
  return files.some(configuresCertificate);
}

/** Runs the command in the Output panel, until it ends. */
function create(tabId: string) {
  const program = useDotnet.getState().tabs[tabId]?.status?.dotnetPath ?? 'dotnet';
  return new Promise<ExitInfo | null>((resolve) => {
    void useOutput
      .getState()
      .run({
        tabId,
        key: CHANNEL,
        kind: 'task',
        label: t('debug.certificate.channel'),
        cwd: '',
        // No folder: the user's home, never the workspace.
        start: () =>
          backend.startProcess(tabId, {
            program,
            args: certificateArgs(currentPlatform()),
            cwd: '',
          }),
        onExit: resolve,
      })
      .then((error) => {
        if (error) resolve(null);
      });
  });
}

async function ask(tabId: string, folder: string) {
  const platform = currentPlatform();
  const offer = certificateOffer(
    await backend.devCertificate().catch(() => 'unknown' as const),
    platform,
  );
  if (!offer) {
    settled = true;
    return;
  }
  // Another project may need it: asked again for that one.
  if (await hasOwnCertificate(folder)) return;
  const trusts = platform !== 'linux';
  const agreed = await askConfirm({
    title: t(`debug.certificate.${offer}.title`),
    message: [
      t(`debug.certificate.${offer}.message`),
      ...(trusts ? [t(`debug.certificate.system.${platform}`)] : []),
    ].join(' '),
    confirmLabel: t(
      offer === 'trust'
        ? 'debug.certificate.trust.confirm'
        : trusts
          ? 'debug.certificate.create.confirm'
          : 'debug.certificate.create.confirmOnly',
    ),
    cancelLabel: t('debug.certificate.skip'),
  });
  settled = true;
  if (!agreed) return;
  await create(tabId);
  // Read again rather than the exit code: created but not trusted is enough to start.
  const now = certificateOffer(await backend.devCertificate().catch(() => 'unknown'), platform);
  const command = `dotnet ${certificateArgs(platform).join(' ')}`;
  if (now === 'create')
    notify.event('error', t('debug.certificate.failed'), { detail: command, toast: true });
  else if (now === 'trust') notify.warning(t('debug.certificate.notTrusted'), command);
}

/**
 * Before the start of a project (`folder`: its directory) with these variables: proposes to
 * create or trust the certificate when it needs one. Resolves once the program may start.
 */
export async function ensureDevCertificate(
  tabId: string,
  folder: string,
  env: Readonly<Record<string, string>>,
): Promise<void> {
  if (settled || !needsDevCertificate(env)) return;
  asking ??= ask(tabId, folder).finally(() => (asking = null));
  await asking;
}

/** Forgets the answer (tests). */
export function resetDevCertificate() {
  settled = false;
  asking = null;
}
