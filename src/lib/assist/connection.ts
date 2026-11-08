// ADO.NET connection strings (`Server=…;Database=…;User ID=…;Password=…`): their entries with
// where each key and value is, the provider they are for (SQL Server, PostgreSQL, MySQL,
// SQLite, Oracle) from the call that takes them or from their keys, and what each key means
// and accepts. The editor explains them on hover, completes keys and values, and underlines a
// key the provider refuses (`Keyword not supported` at run time) or a value it cannot read.
// Pure, tested.

export type DbProvider = 'sqlserver' | 'postgres' | 'mysql' | 'sqlite' | 'oracle';

export const PROVIDERS: readonly DbProvider[] = [
  'sqlserver',
  'postgres',
  'mysql',
  'sqlite',
  'oracle',
];

export const PROVIDER_NAMES: Record<DbProvider, string> = {
  sqlserver: 'SQL Server (Microsoft.Data.SqlClient)',
  postgres: 'PostgreSQL (Npgsql)',
  mysql: 'MySQL / MariaDB (MySqlConnector)',
  sqlite: 'SQLite (Microsoft.Data.Sqlite)',
  oracle: 'Oracle (ODP.NET)',
};

type ValueKind = 'text' | 'bool' | 'int' | 'enum' | 'secret';

export interface ConnectionKey {
  /** The name written by the completion. */
  name: string;
  /** Other names the provider accepts. */
  synonyms: string[];
  /** Key of its explanation (`assist.connection.keys.<id>`). */
  id: string;
  kind: ValueKind;
  values?: string[];
}

const key = (
  name: string,
  id: string,
  kind: ValueKind = 'text',
  synonyms: string[] = [],
  values?: string[],
): ConnectionKey => ({ name, id, kind, synonyms, ...(values ? { values } : {}) });

const BOOL = 'bool' as const;
const INT = 'int' as const;

/** The keys each provider accepts (the common ones; the rarest are left out). */
export const CONNECTION_KEYS: Record<DbProvider, ConnectionKey[]> = {
  sqlserver: [
    key('Server', 'server', 'text', ['Data Source', 'Address', 'Addr', 'Network Address']),
    key('Database', 'database', 'text', ['Initial Catalog']),
    key('User ID', 'user', 'text', ['UID', 'User']),
    key('Password', 'password', 'secret', ['PWD']),
    key(
      'Integrated Security',
      'integratedSecurity',
      'enum',
      ['Trusted_Connection'],
      ['true', 'false', 'SSPI'],
    ),
    key(
      'Authentication',
      'authentication',
      'enum',
      [],
      [
        'SqlPassword',
        'ActiveDirectoryDefault',
        'ActiveDirectoryInteractive',
        'ActiveDirectoryIntegrated',
        'ActiveDirectoryManagedIdentity',
        'ActiveDirectoryPassword',
        'ActiveDirectoryServicePrincipal',
        'ActiveDirectoryDeviceCodeFlow',
        'ActiveDirectoryWorkloadIdentity',
      ],
    ),
    key('Encrypt', 'encrypt', 'enum', [], ['true', 'false', 'Mandatory', 'Optional', 'Strict']),
    key('TrustServerCertificate', 'trustServerCertificate', BOOL, ['Trust Server Certificate']),
    key('MultipleActiveResultSets', 'mars', BOOL, ['Multiple Active Result Sets']),
    key('Connect Timeout', 'connectTimeout', INT, ['Connection Timeout', 'Timeout']),
    key('Command Timeout', 'commandTimeout', INT),
    key('Application Name', 'applicationName', 'text', ['App']),
    key(
      'ApplicationIntent',
      'applicationIntent',
      'enum',
      ['Application Intent'],
      ['ReadWrite', 'ReadOnly'],
    ),
    key('MultiSubnetFailover', 'multiSubnetFailover', BOOL, ['Multi Subnet Failover']),
    key('Pooling', 'pooling', BOOL),
    key('Min Pool Size', 'minPoolSize', INT),
    key('Max Pool Size', 'maxPoolSize', INT),
    key('Persist Security Info', 'persistSecurityInfo', BOOL, ['PersistSecurityInfo']),
    key('AttachDbFilename', 'attachDbFilename', 'text', [
      'Extended Properties',
      'Initial File Name',
    ]),
    key('Failover Partner', 'failoverPartner'),
    key('Workstation ID', 'workstationId', 'text', ['WSID']),
    key('Packet Size', 'packetSize', INT),
    key('Current Language', 'currentLanguage', 'text', ['Language']),
    key('Host Name In Certificate', 'hostNameInCertificate', 'text', ['HostNameInCertificate']),
    key('ConnectRetryCount', 'connectRetryCount', INT, ['Connect Retry Count']),
    key('ConnectRetryInterval', 'connectRetryInterval', INT, ['Connect Retry Interval']),
  ],
  postgres: [
    key('Host', 'server', 'text', ['Server']),
    key('Port', 'port', INT),
    key('Database', 'database', 'text', ['DB']),
    key('Username', 'user', 'text', ['User Name', 'User ID', 'UserId', 'User']),
    key('Password', 'password', 'secret', ['PWD']),
    key(
      'SSL Mode',
      'sslMode',
      'enum',
      ['SslMode'],
      ['Disable', 'Allow', 'Prefer', 'Require', 'VerifyCA', 'VerifyFull'],
    ),
    key('Trust Server Certificate', 'trustServerCertificate', BOOL, ['TrustServerCertificate']),
    key('Integrated Security', 'integratedSecurity', BOOL),
    key('Timeout', 'connectTimeout', INT),
    key('Command Timeout', 'commandTimeout', INT),
    key('Pooling', 'pooling', BOOL),
    key('Minimum Pool Size', 'minPoolSize', INT, ['Min Pool Size']),
    key('Maximum Pool Size', 'maxPoolSize', INT, ['Max Pool Size']),
    key('Search Path', 'searchPath'),
    key('Application Name', 'applicationName'),
    key('Include Error Detail', 'includeErrorDetail', BOOL),
    key('Keepalive', 'keepalive', INT),
    key('Multiplexing', 'multiplexing', BOOL),
    key(
      'Target Session Attributes',
      'targetSessionAttributes',
      'enum',
      [],
      ['any', 'primary', 'standby', 'prefer-primary', 'prefer-standby', 'read-write', 'read-only'],
    ),
    key('Timezone', 'timezone'),
  ],
  mysql: [
    key('Server', 'server', 'text', ['Host', 'Data Source', 'DataSource', 'Address']),
    key('Port', 'port', INT),
    key('Database', 'database', 'text', ['Initial Catalog']),
    key('User ID', 'user', 'text', ['UserID', 'Username', 'Uid', 'User name', 'User']),
    key('Password', 'password', 'secret', ['pwd']),
    key(
      'SslMode',
      'sslMode',
      'enum',
      ['Ssl Mode', 'Ssl-Mode'],
      ['None', 'Preferred', 'Required', 'VerifyCA', 'VerifyFull'],
    ),
    key('AllowPublicKeyRetrieval', 'allowPublicKeyRetrieval', BOOL, ['Allow Public Key Retrieval']),
    key('Connection Timeout', 'connectTimeout', INT, ['Connect Timeout']),
    key('Default Command Timeout', 'commandTimeout', INT, ['Command Timeout']),
    key('Pooling', 'pooling', BOOL),
    key('Minimum Pool Size', 'minPoolSize', INT, ['Min Pool Size', 'MinPoolSize']),
    key('Maximum Pool Size', 'maxPoolSize', INT, ['Max Pool Size', 'MaxPoolSize']),
    key('CharSet', 'charSet', 'text', ['Character Set']),
    key('Allow User Variables', 'allowUserVariables', BOOL, ['AllowUserVariables']),
    key('Convert Zero Datetime', 'convertZeroDatetime', BOOL, ['ConvertZeroDateTime']),
    key('TreatTinyAsBoolean', 'treatTinyAsBoolean', BOOL, ['Treat Tiny As Boolean']),
    key(
      'GuidFormat',
      'guidFormat',
      'enum',
      ['Guid Format'],
      [
        'Default',
        'None',
        'Char36',
        'Char32',
        'Binary16',
        'TimeSwapBinary16',
        'LittleEndianBinary16',
      ],
    ),
  ],
  sqlite: [
    key('Data Source', 'dataSource', 'text', ['DataSource', 'Filename']),
    key('Mode', 'sqliteMode', 'enum', [], ['ReadWriteCreate', 'ReadWrite', 'ReadOnly', 'Memory']),
    key('Cache', 'sqliteCache', 'enum', [], ['Default', 'Private', 'Shared']),
    key('Password', 'password', 'secret'),
    key('Foreign Keys', 'foreignKeys', BOOL),
    key('Recursive Triggers', 'recursiveTriggers', BOOL),
    key('Default Timeout', 'commandTimeout', INT, ['Command Timeout']),
    key('Pooling', 'pooling', BOOL),
  ],
  oracle: [
    key('Data Source', 'oracleDataSource'),
    key('User Id', 'user'),
    key('Password', 'password', 'secret'),
    key('DBA Privilege', 'dbaPrivilege', 'enum', [], ['SYSDBA', 'SYSOPER']),
    key('Pooling', 'pooling', BOOL),
    key('Min Pool Size', 'minPoolSize', INT),
    key('Max Pool Size', 'maxPoolSize', INT),
    key('Connection Timeout', 'connectTimeout', INT),
    key('Statement Cache Size', 'statementCacheSize', INT),
    key('Validate Connection', 'validateConnection', BOOL),
    key('Persist Security Info', 'persistSecurityInfo', BOOL),
  ],
};

/** Keys compared as the providers do: case and spaces ignored. */
export const normalizeKey = (k: string) => k.toLowerCase().replace(/[\s_-]+/g, '');

/** The key a name is, for a provider (`null`: the provider does not know it). */
export function keyOf(provider: DbProvider, name: string): ConnectionKey | null {
  const n = normalizeKey(name);
  return (
    CONNECTION_KEYS[provider].find(
      (k) => normalizeKey(k.name) === n || k.synonyms.some((s) => normalizeKey(s) === n),
    ) ?? null
  );
}

export interface ConnectionEntry {
  /** As written, trimmed. */
  key: string;
  value: string;
  /** Offsets in the string (the entry's key and value, trimmed, quotes excluded). */
  keyStart: number;
  keyEnd: number;
  valueStart: number;
  valueEnd: number;
  /** Where the entry starts (after the previous `;`) and ends (before its `;`). */
  start: number;
  end: number;
}

/** The entries of a connection string (`"…"` and `'…'` values may hold a `;`). */
export function parseConnectionString(text: string): ConnectionEntry[] {
  const out: ConnectionEntry[] = [];
  let i = 0;
  while (i <= text.length) {
    const start = i;
    const eq = text.indexOf('=', i);
    const semi = text.indexOf(';', i);
    if (eq < 0 || (semi >= 0 && semi < eq)) {
      // A part without `=`: a key being typed.
      const end = semi < 0 ? text.length : semi;
      const raw = text.slice(start, end);
      if (raw.trim()) {
        const lead = raw.length - raw.trimStart().length;
        out.push({
          key: raw.trim(),
          value: '',
          keyStart: start + lead,
          keyEnd: start + lead + raw.trim().length,
          valueStart: end,
          valueEnd: end,
          start,
          end,
        });
      }
      if (semi < 0) break;
      i = semi + 1;
      continue;
    }
    const rawKey = text.slice(start, eq);
    const lead = rawKey.length - rawKey.trimStart().length;
    let j = eq + 1;
    while (j < text.length && text[j] === ' ') j++;
    let valueStart = j;
    let valueEnd: number;
    let end: number;
    if (text[j] === '"' || text[j] === "'") {
      const quote = text[j];
      let k = j + 1;
      for (; k < text.length; k++) {
        if (text[k] === quote) {
          if (text[k + 1] === quote) {
            k++;
            continue;
          }
          break;
        }
      }
      valueStart = j + 1;
      valueEnd = Math.min(k, text.length);
      const next = text.indexOf(';', k);
      end = next < 0 ? text.length : next;
    } else {
      const next = text.indexOf(';', j);
      end = next < 0 ? text.length : next;
      valueEnd = end;
      while (valueEnd > valueStart && text[valueEnd - 1] === ' ') valueEnd--;
    }
    out.push({
      key: rawKey.trim(),
      value: text.slice(valueStart, valueEnd),
      keyStart: start + lead,
      keyEnd: start + lead + rawKey.trim().length,
      valueStart,
      valueEnd,
      start,
      end,
    });
    if (end >= text.length) break;
    i = end + 1;
  }
  return out;
}

const SERVER_KEYS = ['server', 'datasource', 'host', 'address', 'filename', 'addr'];
const STRONG_KEYS = [...SERVER_KEYS, 'database', 'initialcatalog', 'userid', 'uid', 'username'];

/** A text that reads as a connection string: a server or file, and another known key. */
export function looksLikeConnectionString(text: string): boolean {
  if (!text.includes('=') || text.length > 4000 || /[\r\n]/.test(text.trim())) return false;
  const entries = parseConnectionString(text).filter((e) => e.value);
  if (entries.length < 1) return false;
  const keys = entries.map((e) => normalizeKey(e.key));
  if (!keys.some((k) => SERVER_KEYS.includes(k))) return false;
  // `Data Source=app.db` alone is a SQLite string; otherwise two known keys at least.
  const known = keys.filter((k) =>
    PROVIDERS.some((p) => keyOf(p, k) !== null || STRONG_KEYS.includes(k)),
  );
  return (
    known.length >= 2 ||
    (entries.length === 1 && /\.(db|sqlite3?)$|:memory:/i.test(entries[0].value))
  );
}

/** The provider a call names: `UseNpgsql(…)`, `new SqlConnection(…)`… */
export function providerOfCall(name: string): DbProvider | null {
  const n = /[\w$]+$/.exec(name)?.[0] ?? name;
  if (/^(UseSqlServer|UseAzureSql|SqlConnection|SqlConnectionStringBuilder|AddSqlServer)$/.test(n))
    return 'sqlserver';
  if (/^(UseNpgsql|NpgsqlConnection|NpgsqlConnectionStringBuilder|AddNpgsql\w*)$/.test(n))
    return 'postgres';
  // `NpgsqlDataSource.Create(…)`.
  if (n === 'Create' && /NpgsqlDataSource\.Create$/.test(name)) return 'postgres';
  if (/^(UseMySql|UseMySQL|MySqlConnection|MySqlConnectionStringBuilder|AddMySql\w*)$/.test(n))
    return 'mysql';
  if (/^(UseSqlite|SqliteConnection|SqliteConnectionStringBuilder|AddSqlite)$/.test(n))
    return 'sqlite';
  if (/^(UseOracle|OracleConnection|OracleConnectionStringBuilder|AddOracle)$/.test(n))
    return 'oracle';
  return null;
}

/** The provider a connection string is most likely for, from its keys and values. */
export function guessProvider(entries: readonly ConnectionEntry[]): DbProvider {
  const get = (...names: string[]) =>
    entries.find((e) => names.includes(normalizeKey(e.key)))?.value ?? null;
  const keys = entries.map((e) => normalizeKey(e.key));
  const has = (...names: string[]) => names.some((n) => keys.includes(n));
  const port = get('port');
  const source = get('datasource', 'server', 'host', 'filename', 'address') ?? '';
  if (/\(description\s*=/i.test(source) || /^[\w.-]+:\d+\/\w+/.test(source)) return 'oracle';
  if (port === '5432') return 'postgres';
  if (port === '3306') return 'mysql';
  if (
    /\.(db|sqlite3?)$|:memory:/i.test(source) ||
    has('mode', 'cache', 'foreignkeys', 'recursivetriggers', 'filename')
  )
    return 'sqlite';
  if (
    has(
      'initialcatalog',
      'integratedsecurity',
      'trustedconnection',
      'trustservercertificate',
      'multipleactiveresultsets',
      'encrypt',
      'applicationintent',
      'multisubnetfailover',
      'attachdbfilename',
    ) ||
    /\(localdb\)|\\|^tcp:|\.database\.windows\.net/i.test(source)
  )
    return 'sqlserver';
  if (
    has(
      'allowpublickeyretrieval',
      'charset',
      'characterset',
      'allowuservariables',
      'treattinyasboolean',
      'convertzerodatetime',
      'guidformat',
    )
  )
    return 'mysql';
  if (
    has(
      'host',
      'username',
      'searchpath',
      'includeerrordetail',
      'multiplexing',
      'targetsessionattributes',
    )
  )
    return 'postgres';
  return 'sqlserver';
}

export type ConnectionProblem =
  | { code: 'unknown-key'; entry: ConnectionEntry }
  | {
      code: 'bad-value';
      entry: ConnectionEntry;
      expected: 'bool' | 'int' | 'enum';
      values?: string[];
    }
  | { code: 'duplicate'; entry: ConnectionEntry }
  | { code: 'missing-value'; entry: ConnectionEntry };

/** What the provider would refuse, or what reads wrong. */
export function checkConnectionString(
  entries: readonly ConnectionEntry[],
  provider: DbProvider,
): ConnectionProblem[] {
  const out: ConnectionProblem[] = [];
  const seen = new Map<string, ConnectionEntry>();
  for (const entry of entries) {
    if (!entry.key) continue;
    const k = keyOf(provider, entry.key);
    if (!k) {
      out.push({ code: 'unknown-key', entry });
      continue;
    }
    if (seen.has(k.id)) out.push({ code: 'duplicate', entry });
    seen.set(k.id, entry);
    const value = entry.value.trim();
    if (!value) {
      if (entry.valueStart === entry.end && entry.end === entry.keyEnd)
        out.push({ code: 'missing-value', entry });
      continue;
    }
    if (k.kind === 'bool' && !/^(true|false|yes|no)$/i.test(value))
      out.push({ code: 'bad-value', entry, expected: 'bool' });
    else if (k.kind === 'int' && !/^\d+$/.test(value))
      out.push({ code: 'bad-value', entry, expected: 'int' });
    else if (
      k.kind === 'enum' &&
      k.values &&
      !k.values.some((v) => normalizeKey(v) === normalizeKey(value))
    )
      out.push({ code: 'bad-value', entry, expected: 'enum', values: k.values });
  }
  return out;
}

/** A value as shown: a password masked. */
export function shownValue(provider: DbProvider, entry: ConnectionEntry): string {
  const k = keyOf(provider, entry.key);
  return k?.kind === 'secret' && entry.value ? '••••••' : entry.value;
}

/** What to complete at an offset: a key (with those already written), or a key's value. */
export function connectionCompletionAt(
  text: string,
  offset: number,
):
  | { part: 'key'; from: number; to: number; present: string[] }
  | { part: 'value'; from: number; to: number; key: string }
  | null {
  const entries = parseConnectionString(text);
  const entry = entries.find((e) => offset >= e.start && offset <= e.end);
  const present = entries.filter((e) => e !== entry).map((e) => normalizeKey(e.key));
  if (!entry) return { part: 'key', from: offset, to: offset, present };
  const eq = text.indexOf('=', entry.start);
  if (eq < 0 || eq >= entry.end || offset <= eq) {
    const lead =
      text.slice(entry.start, entry.end).length -
      text.slice(entry.start, entry.end).trimStart().length;
    return {
      part: 'key',
      from: entry.start + lead,
      to: eq >= 0 && eq < entry.end ? eq : entry.end,
      present,
    };
  }
  return { part: 'value', from: entry.valueStart, to: entry.valueEnd, key: entry.key };
}
