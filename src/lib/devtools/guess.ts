// The tool a text belongs in, for the editor's "Open in developer tools": JSON, XML, a JWT, a
// GUID, a colour, a timestamp, a number, Base64 or URL-encoded text; else the encoders. Pure,
// tested.
import type { DevToolId } from '../../store/devTools';
import { parseColor } from './color';
import { describeGuid } from './guid';
import { parseTimestamp } from './encode';

export function guessTool(text: string): DevToolId {
  const s = text.trim();
  // `{0F8FAD5B-…}` is a GUID before it is JSON.
  if (describeGuid(s)) return 'guid';
  if (/^[[{]/.test(s)) return 'json';
  if (/^</.test(s)) return 'xml';
  if (/^(bearer\s+)?eyJ[\w-]+\.[\w-]*\.[\w-]*$/i.test(s)) return 'jwt';
  if (parseColor(s) || parseColor(s, 'argb')) return 'color';
  if (/^(0x[0-9a-f_]+|0b[01_]+|0o[0-7_]+)$/i.test(s)) return 'bases';
  if (/^\\?\/Date\(|^\d{4}-\d{2}-\d{2}T/.test(s) || (/^\d{10,18}$/.test(s) && parseTimestamp(s)))
    return 'time';
  if (/^-?\d+$/.test(s)) return 'bases';
  return 'encode';
}
