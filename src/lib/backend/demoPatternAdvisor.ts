// Demo engine of the pattern advisor (issue #97): the simulated provider's answer to
// `suggest_patterns`. It reads the catalogue sent in the prompt ("## <id> — <title>" sections),
// keeps the two guided sections sharing the most words with the need, and answers a payment
// need with the Strategy (its parameters named, so the dialog shows filled-in settings) and the
// Decorator. No network.
import type { AiRequest } from '@bestiaire/ai';

const textOf = (request: AiRequest) =>
  (request.messages[0]?.content ?? []).map((p) => (p.type === 'text' ? p.text : '')).join('');

const words = (text: string) =>
  new Set(
    (
      text
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .match(/\p{L}{4,}/gu) ?? []
    ).map((w) => w.slice(0, 5)),
  );

export function advisorStep(
  request: AiRequest,
): { text: string; calls?: { name: string; arguments: unknown }[] } | null {
  if (!(request.system ?? '').startsWith('You are the design pattern advisor of Baku')) return null;
  const prompt = textOf(request);
  const need = /<need>\n([\s\S]*?)\n<\/need>/.exec(prompt)?.[1] ?? '';
  const french = /in French\.$/.test(prompt.trim());
  const say = (fr: string, en: string) => (french ? fr : en);
  const wanted = words(need);
  const payment = /pay|paie|plaća|plac/i.test(need);
  const sections = prompt
    .split(/\n(?=## )/)
    .filter((s) => s.startsWith('## '))
    .map((section) => {
      const id = /^## (\S+)/.exec(section)![1];
      const own = words(section);
      const score = [...wanted].filter((w) => own.has(w)).length;
      const use = /Use when: ([^/\n]+)/.exec(section)?.[1]?.trim() ?? '';
      return { id, score, use };
    })
    // Only templates with a guide; a payment need goes to the Strategy, then the Decorator.
    .filter((s) => s.use)
    .map((s) => ({
      ...s,
      score:
        payment && s.id.endsWith('.strategy')
          ? 100
          : payment && s.id.endsWith('.decorator')
            ? 50
            : s.score,
    }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);
  const suggestions = sections.map((s, index) => ({
    id: s.id,
    reason:
      index === 0
        ? say(
            payment
              ? 'Chaque moyen de paiement devient une stratégie derrière `IPaymentStrategy` ; en ajouter un revient à ajouter une classe, sans toucher aux autres.'
              : `C’est le cas typique : ${s.use.charAt(0).toLowerCase()}${s.use.slice(1)}.`,
            payment
              ? 'Each payment method becomes a strategy behind `IPaymentStrategy`; adding one means adding a class, without touching the others.'
              : `The typical case: ${s.use.charAt(0).toLowerCase()}${s.use.slice(1)}.`,
          )
        : say(
            payment
              ? 'En complément : journaliser et chronométrer chaque paiement, sans modifier les stratégies.'
              : 'Utile en complément, autour de la première suggestion.',
            payment
              ? 'On top of it: log and time every payment, without changing the strategies.'
              : 'Useful on top of the first suggestion.',
          ),
    parameters:
      payment && s.id.endsWith('.strategy')
        ? [
            { id: 'name', value: 'Payment' },
            { id: 'strategies', value: 'Card, PayPal, Twint' },
          ]
        : [],
  }));
  return {
    text: '',
    calls: [
      {
        name: 'suggest_patterns',
        arguments: {
          suggestions,
          advice: suggestions.length
            ? say(
                '- Générez le premier patron, puis remplissez chaque implémentation.\n- Enregistrez les services si le projet utilise l’injection de dépendances.\n- Cochez « demander à l’assistant IA » dans l’aperçu pour adapter le code à votre besoin.',
                '- Generate the first pattern, then fill in each implementation.\n- Register the services if the project uses dependency injection.\n- Tick "ask the AI assistant" in the preview to adapt the code to your need.',
              )
            : '',
        },
      },
    ],
  };
}
