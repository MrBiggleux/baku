// Values that say more than they show, in any document (lib/assist/values.ts): a Unix
// timestamp or .NET ticks show their date, a JWT its claims and expiry, a GUID its version (and
// the creation time of a v7), a Base64 string its text, a `0x…` / `0b…` literal its other
// bases. Hover only: nothing is underlined, nothing leaves the machine.
import { t } from '../i18n';
import { describeValue, valueAt } from '../lib/assist/values';
import { code, dateTimeText, md, relativeText } from './assistShared';
import { LANGUAGES, PLAIN_TEXT } from './languages';
import { monaco } from './monaco';

const MAX_LINE = 4000;
const MAX_TEXT = 300;

const shorten = (s: string) => (s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT - 1)}…` : s);
const json = (value: unknown) => shorten(JSON.stringify(value, null, 2));

function hoverFor(
  model: monaco.editor.ITextModel,
  position: monaco.Position,
): monaco.languages.Hover | null {
  const line = model.getLineContent(position.lineNumber);
  if (line.length > MAX_LINE) return null;
  const found = valueAt(line, position.column - 1);
  if (!found) return null;
  let info;
  try {
    info = describeValue(found);
  } catch {
    return null;
  }
  if (!info) return null;
  const range = new monaco.Range(
    position.lineNumber,
    found.start + 1,
    position.lineNumber,
    found.end + 1,
  );
  const title = (key: string) => `**${md(t(`assist.values.${key}` as never))}**`;
  const parts: string[] = [];
  switch (info.kind) {
    case 'timestamp':
      parts.push(`${title(info.unit)}`);
      parts.push(`${md(dateTimeText(info.date, true))} (UTC)`);
      parts.push(`${md(dateTimeText(info.date))} · *${md(relativeText(info.date))}*`);
      break;
    case 'jwt': {
      parts.push(title('jwt'));
      const status = info.expired
        ? `⚠ ${md(t('assist.values.expired'))}`
        : info.notYetValid
          ? `⚠ ${md(t('assist.values.notYetValid'))}`
          : `✓ ${md(t('assist.values.valid'))}`;
      parts.push(status);
      if (info.times.length)
        parts.push(
          info.times
            .map(
              (x) =>
                `- ${code(x.claim)} ${md(dateTimeText(x.date))} · *${md(relativeText(x.date))}*`,
            )
            .join('\n'),
        );
      parts.push(`\`\`\`json\n${json(info.payload)}\n\`\`\``);
      parts.push(`*${md(t('assist.values.signatureNotChecked'))}*`);
      break;
    }
    case 'guid':
      parts.push(
        `${title('guid')} · ${md(t('assist.values.guidVersion', { version: info.version }))}`,
      );
      if (info.time) parts.push(`${md(t('assist.values.created'))} ${md(dateTimeText(info.time))}`);
      break;
    case 'integer':
      parts.push(title('integer'));
      parts.push(
        [
          `- ${md(t('assist.values.decimal'))} ${code(info.decimal)}`,
          `- ${md(t('assist.values.hex'))} ${code(info.hex)}`,
          `- ${md(t('assist.values.binary'))} ${code(info.binary)}`,
        ].join('\n'),
      );
      break;
    case 'base64':
      parts.push(title('base64'));
      parts.push(`\`\`\`text\n${shorten(info.text).replace(/```/g, "'''")}\n\`\`\``);
      break;
  }
  return { range, contents: [{ value: parts.join('\n\n') }] };
}

for (const language of [...LANGUAGES.map((l) => l.id), PLAIN_TEXT.id])
  monaco.languages.registerHoverProvider(language, {
    provideHover: (model, position) => hoverFor(model, position),
  });
