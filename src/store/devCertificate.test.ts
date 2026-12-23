// The question about the HTTPS certificate, through the stores and the demo engine.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backend } from '../lib/backend';
import { answer, useConfirmations } from '../lib/confirm';
import { ensureDevCertificate, resetDevCertificate } from './devCertificate';
import { useNotifications } from './notifications';
import { useOutput } from './output';

const FOLDER = '/demo/contoso-shop/src/Contoso.Shop.Api';
const HTTPS = { ASPNETCORE_URLS: 'https://localhost:7043' };
const asked = () => vi.waitFor(() => expect(useConfirmations.getState().pending).not.toBeNull());
const agent = (system: string) => vi.stubGlobal('navigator', { userAgent: system });

describe('ensureDevCertificate', () => {
  beforeEach(() => {
    resetDevCertificate();
    agent('Macintosh');
    useOutput.setState({ tabs: {} });
  });
  afterEach(() => {
    answer(false);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('asks nothing without https, nor when the certificate is trusted', async () => {
    const check = vi.spyOn(backend, 'devCertificate').mockResolvedValue('trusted');
    await ensureDevCertificate('t', FOLDER, { ASPNETCORE_URLS: 'http://localhost:5043' });
    expect(check).not.toHaveBeenCalled();
    await ensureDevCertificate('t', FOLDER, HTTPS);
    await ensureDevCertificate('t', FOLDER, HTTPS);
    // Known for the rest of the session: the next starts do not wait for the tool.
    expect(check).toHaveBeenCalledTimes(1);
    expect(useConfirmations.getState().pending).toBeNull();
  });

  it('creates it outside the workspace, then lets the program start', async () => {
    vi.spyOn(backend, 'devCertificate')
      .mockResolvedValueOnce('missing')
      .mockResolvedValueOnce('trusted');
    const start = vi.spyOn(backend, 'startProcess');
    // Two members of a compound configuration: one question.
    const ready = Promise.all([
      ensureDevCertificate('t', FOLDER, HTTPS),
      ensureDevCertificate('t', FOLDER, HTTPS),
    ]);
    await asked();
    answer(true);
    await ready;
    expect(start).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0][1]).toMatchObject({
      args: ['dev-certs', 'https', '--trust'],
      cwd: '',
    });
    expect(useOutput.getState().tabs.t.channels[0].status).toBe('succeeded');
  });

  it('starts anyway when refused, and does not ask again', async () => {
    vi.spyOn(backend, 'devCertificate').mockResolvedValue('missing');
    const start = vi.spyOn(backend, 'startProcess');
    const ready = ensureDevCertificate('t', FOLDER, HTTPS);
    await asked();
    answer(false);
    await ready;
    await ensureDevCertificate('t', FOLDER, HTTPS);
    expect(start).not.toHaveBeenCalled();
  });

  it('gives the command when the certificate could not be created', async () => {
    vi.spyOn(backend, 'devCertificate').mockResolvedValue('missing');
    vi.spyOn(backend, 'startProcess').mockRejectedValue({ code: 'not-found', subject: 'dotnet' });
    const ready = ensureDevCertificate('t', FOLDER, HTTPS);
    await asked();
    answer(true);
    await ready;
    expect(JSON.stringify(useNotifications.getState())).toContain('dotnet dev-certs https --trust');
  });
});
