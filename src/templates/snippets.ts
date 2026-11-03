// Live templates of the editor for the small design patterns (issue #55), in Monaco's snippet
// syntax (`${1:Name}` placeholders, `$0` the final cursor). The bigger patterns, with several
// files and the project's conventions, are in the "New from pattern" dialog (patterns/).
// Registered by src/editor/snippets.ts; their titles are in the `patterns.snippets` locale zone.

export type SnippetId =
  | 'singleton'
  | 'strategy'
  | 'factory'
  | 'builder'
  | 'decorator'
  | 'observer'
  | 'command'
  | 'result'
  | 'store';

export interface PatternSnippet {
  /** What is typed: `singleton`, `strategy`… */
  prefix: SnippetId;
  /** Monaco languages (`angular-ts`: TypeScript of the Angular projects). */
  languages: readonly string[];
  body: string;
}

const CSHARP = ['csharp'];
const TS = ['typescript', 'angular-ts'];

export const PATTERN_SNIPPETS: readonly PatternSnippet[] = [
  {
    prefix: 'singleton',
    languages: CSHARP,
    body: `public sealed class \${1:Name}
{
    private static readonly System.Lazy<\${1:Name}> LazyInstance = new System.Lazy<\${1:Name}>(() => new \${1:Name}());

    private \${1:Name}()
    {
    }

    public static \${1:Name} Instance => LazyInstance.Value;
    $0
}`,
  },
  {
    prefix: 'strategy',
    languages: CSHARP,
    body: `public interface I\${1:Name}Strategy
{
    string Key { get; }

    \${2:void} Execute(\${3});
}

public sealed class \${4:Default}\${1:Name}Strategy : I\${1:Name}Strategy
{
    public string Key => "\${4/(.*)/\${1:/downcase}/}";

    public \${2:void} Execute(\${3})
    {
        $0
    }
}`,
  },
  {
    prefix: 'factory',
    languages: CSHARP,
    body: `public static class \${1:Product}Factory
{
    public static I\${1:Product} Create(\${2:string} kind) => kind switch
    {
        \${3:"default"} => new \${4:Default}\${1:Product}(),
        _ => throw new System.ArgumentOutOfRangeException(nameof(kind), kind, "Unknown kind."),
    };
}$0`,
  },
  {
    prefix: 'builder',
    languages: CSHARP,
    body: `public sealed class \${1:Product}Builder
{
    private \${2:string} _\${3:name} = \${4:string.Empty};

    public \${1:Product}Builder With\${3/(.*)/\${1:/capitalize}/}(\${2:string} value)
    {
        _\${3:name} = value;
        return this;
    }

    public \${1:Product} Build() => new \${1:Product}(_\${3:name});$0
}`,
  },
  {
    prefix: 'decorator',
    languages: CSHARP,
    body: `public sealed class \${1:Logging}\${2:Service} : I\${2:Service}
{
    private readonly I\${2:Service} _inner;

    public \${1:Logging}\${2:Service}(I\${2:Service} inner)
    {
        _inner = inner;
    }

    $0
}`,
  },
  {
    prefix: 'observer',
    languages: CSHARP,
    body: `public event System.EventHandler<\${1:Changed}EventArgs>? \${1:Changed};

protected virtual void On\${1:Changed}(\${1:Changed}EventArgs e) => \${1:Changed}?.Invoke(this, e);$0`,
  },
  {
    prefix: 'command',
    languages: CSHARP,
    body: `public sealed class \${1:Name}Command : I\${2:Command}
{
    public void Execute()
    {
        $0
    }

    public void Undo()
    {
    }
}`,
  },
  {
    prefix: 'result',
    languages: CSHARP,
    body: `public sealed record \${1:Result}<T>(bool IsSuccess, T? Value, string? Error)
{
    public static \${1:Result}<T> Success(T value) => new(true, value, null);

    public static \${1:Result}<T> Failure(string error) => new(false, default, error);
}$0`,
  },
  {
    prefix: 'singleton',
    languages: TS,
    body: `export class \${1:Name} {
  private static instance: \${1:Name} | undefined;

  private constructor() {}

  static get(): \${1:Name} {
    return (\${1:Name}.instance ??= new \${1:Name}());
  }
  $0
}`,
  },
  {
    prefix: 'strategy',
    languages: TS,
    body: `export interface \${1:Name}Strategy {
  readonly key: string;
  execute(\${2:input: number}): \${3:number};
}

export class \${4:Default}\${1:Name}Strategy implements \${1:Name}Strategy {
  readonly key = '\${4/(.*)/\${1:/downcase}/}';

  execute(\${2:input: number}): \${3:number} {
    $0
  }
}`,
  },
  {
    prefix: 'factory',
    languages: TS,
    body: `const CREATORS: Record<\${1:Kind}, () => \${2:Product}> = {
  \${3:'default'}: () => new \${4:Default}\${2:Product}(),
};

export const create\${2:Product} = (kind: \${1:Kind}): \${2:Product} => CREATORS[kind]();$0`,
  },
  {
    prefix: 'decorator',
    languages: TS,
    body: `export class \${1:Logging}\${2:Service} implements \${2:Service} {
  constructor(private readonly inner: \${2:Service}) {}

  $0
}`,
  },
  {
    prefix: 'observer',
    languages: TS,
    body: `private readonly \${1:changes} = new Subject<\${2:Change}>();
readonly \${1:changes}$: Observable<\${2:Change}> = this.\${1:changes}.asObservable();$0`,
  },
  {
    prefix: 'store',
    languages: TS,
    body: `private readonly state = signal<\${1:State}>(\${2:INITIAL});
readonly \${3:items} = computed(() => this.state().\${3:items});

update(change: Partial<\${1:State}>): void {
  this.state.update((s) => ({ ...s, ...change }));
}$0`,
  },
];
