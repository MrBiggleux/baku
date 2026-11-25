// Ready-made patterns offered in an empty regular expression: the everyday ones, written to be
// readable and anchored (a value checked whole). Their names are `regex.library.<id>`.
import type { Flavour } from './parse';

export interface LibraryPattern {
  id: string;
  pattern: string;
  /** Only for this flavour (.NET-specific syntax). */
  flavour?: Flavour;
}

export const REGEX_LIBRARY: readonly LibraryPattern[] = [
  // Practical, not RFC 5322: one @, no spaces, a dot in the domain.
  { id: 'email', pattern: '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$' },
  {
    id: 'guid',
    pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$',
  },
  { id: 'isoDate', pattern: '^\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])$' },
  { id: 'frenchDate', pattern: '^(0[1-9]|[12]\\d|3[01])/(0[1-9]|1[0-2])/\\d{4}$' },
  { id: 'time', pattern: '^([01]\\d|2[0-3]):[0-5]\\d(:[0-5]\\d)?$' },
  {
    id: 'ipv4',
    pattern: '^((25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)\\.){3}(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)$',
  },
  { id: 'url', pattern: '^https?://[^\\s/$.?#][^\\s]*$' },
  { id: 'frenchPhone', pattern: '^(?:\\+33\\s?|0)[1-9](?:[\\s.-]?\\d{2}){4}$' },
  { id: 'frenchPostalCode', pattern: '^(?:0[1-9]|[1-8]\\d|9[0-8])\\d{3}$' },
  { id: 'integer', pattern: '^-?\\d+$' },
  { id: 'decimal', pattern: '^-?\\d+(?:[.,]\\d+)?$' },
  { id: 'hexColor', pattern: '^#(?:[0-9a-fA-F]{3}){1,2}$' },
  { id: 'slug', pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$' },
  {
    id: 'semver',
    pattern:
      '^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-([0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*))?(?:\\+([0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*))?$',
  },
  { id: 'password', pattern: '^(?=.*[a-z])(?=.*[A-Z])(?=.*\\d).{8,}$' },
  { id: 'iban', pattern: '^[A-Z]{2}\\d{2}[A-Z0-9]{11,30}$' },
  { id: 'trim', pattern: '^\\s+|\\s+$' },
  { id: 'repeatedWord', pattern: '\\b(\\w+)\\s+\\1\\b' },
  { id: 'csharpIdentifier', pattern: '^@?[\\p{L}_][\\p{L}\\p{Nd}_]*$', flavour: 'dotnet' },
];
