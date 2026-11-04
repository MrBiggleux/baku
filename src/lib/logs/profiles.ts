// Formats of the kit offered in the format list of the log view (issue #57): those of .NET and
// web applications; the others are detected only, and shown by their id.
export const LOG_PROFILES = [
  'json',
  'aspnetcore',
  'aspnetcore-systemd',
  'serilog-console',
  'serilog',
  'nlog',
  'log4net',
  'log4j-xml',
  'generic',
  'logfmt',
  'syslog5424',
  'journalctl-short',
  'raw',
] as const;
export type ListedProfile = (typeof LOG_PROFILES)[number];
