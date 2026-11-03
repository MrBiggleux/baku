// Pattern templates of the demo (issue #55): a user templates folder with a "Value object"
// template, and a workspace template of Contoso.Shop (`.baku/templates/domain-event`), so that the
// dialog shows the three sources next to the built-in ones. Plain texts on the simulated disk.
import { DEMO_FILES } from './demoData';
import { setContent } from './demoFs';

/** The user's templates folder of the demo (the app: `<app config>/templates`). */
export const DEMO_USER_TEMPLATES = '/demo/user-templates';

const VALUE_OBJECT = JSON.stringify(
  {
    format: 1,
    id: 'user.value-object',
    language: 'csharp',
    category: 'architecture',
    title: { en: 'Value object', fr: 'Objet valeur', sr: 'Objekat vrednosti' },
    description: {
      en: 'An immutable value compared by its content, checked when created.',
      fr: 'Une valeur immuable comparée par son contenu, vérifiée à la création.',
      sr: 'Nepromenljiva vrednost koja se poredi po sadržaju, proverena pri pravljenju.',
    },
    diagram:
      'classDiagram\n  class {{name}} {\n    +string Value\n    +Create(string value)$ {{name}}\n  }',
    parameters: [
      {
        id: 'name',
        type: 'identifier',
        title: { en: 'Name', fr: 'Nom', sr: 'Naziv' },
        default: 'EmailAddress',
      },
    ],
    files: [{ path: '{{name}}.cs', template: 'ValueObject.cs.tpl' }],
  },
  null,
  2,
);

const VALUE_OBJECT_CS = `using System;

/// <summary>A value compared by its content.</summary>
public sealed record {{name}}
{
    private {{name}}(string value) => Value = value;

    public string Value { get; }

    public static {{name}} Create(string value) =>
        string.IsNullOrWhiteSpace(value)
            ? throw new ArgumentException("{{name}} cannot be empty.", nameof(value))
            : new {{name}}(value.Trim());

    public override string ToString() => Value;
}
`;

const DOMAIN_EVENT = JSON.stringify(
  {
    format: 1,
    id: 'contoso.domain-event',
    language: 'csharp',
    category: 'architecture',
    title: {
      en: 'Domain event (Contoso)',
      fr: 'Événement de domaine (Contoso)',
      sr: 'Događaj domena (Contoso)',
    },
    description: {
      en: 'The team’s domain event: a record with its id and time, and its handler.',
      fr: 'L’événement de domaine de l’équipe : un record avec son identifiant et sa date, et son gestionnaire.',
      sr: 'Događaj domena tima: record sa identifikatorom i vremenom, i njegov rukovalac.',
    },
    diagram:
      'classDiagram\n  class {{name}} {\n    +Guid Id\n    +DateTimeOffset OccurredAt\n  }\n  {{name}}Handler ..> {{name}} : handles',
    parameters: [
      {
        id: 'name',
        type: 'identifier',
        title: { en: 'Event', fr: 'Événement', sr: 'Događaj' },
        default: 'OrderPlaced',
      },
    ],
    files: [
      { path: '{{name}}.cs', template: 'Event.cs.tpl' },
      { path: '{{name}}Handler.cs', template: 'Handler.cs.tpl' },
    ],
    registration: {
      lines: ['{{services}}.AddScoped<{{name}}Handler>();'],
      usings: ['{{namespace}}'],
    },
  },
  null,
  2,
);

const EVENT_CS = `using System;

public sealed record {{name}}(Guid Id, DateTimeOffset OccurredAt);
`;

const HANDLER_CS = `using System.Threading;
using System.Threading.Tasks;

public sealed class {{name}}Handler
{
    public Task HandleAsync({{name}} domainEvent, CancellationToken cancellationToken = default)
    {
        // TODO: react to {{name}}.
        return Task.CompletedTask;
    }
}
`;

const files: [string, string, string][] = [
  [DEMO_USER_TEMPLATES, 'value-object/template.json', VALUE_OBJECT],
  [DEMO_USER_TEMPLATES, 'value-object/ValueObject.cs.tpl', VALUE_OBJECT_CS],
  ['/demo/contoso-shop', '.baku/templates/domain-event/template.json', DOMAIN_EVENT],
  ['/demo/contoso-shop', '.baku/templates/domain-event/Event.cs.tpl', EVENT_CS],
  ['/demo/contoso-shop', '.baku/templates/domain-event/Handler.cs.tpl', HANDLER_CS],
];
for (const [root, path, text] of files) {
  DEMO_FILES[root] = [...(DEMO_FILES[root] ?? []), { path }];
  setContent(root, path, text);
}
