using System;
using System.Threading;
using System.Threading.Tasks;
{{#if mediatr}}
using MediatR;
{{/if}}

{{#if mediatr}}
public sealed class {{name}}Handler : IRequestHandler<{{name}}{{kind|pascal}}, {{result}}>
{{else}}
public sealed class {{name}}Handler : I{{kind|pascal}}Handler<{{name}}{{kind|pascal}}, {{result}}>
{{/if}}
{
    public Task<{{result}}> Handle({{name}}{{kind|pascal}} {{kind}}, CancellationToken cancellationToken)
    {
        // TODO: {{#if kind == "command"}}carry out the command (validate, change, save){{else}}read the answer (no change){{/if}}.
        throw new NotImplementedException();
    }
}
