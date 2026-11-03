using System;
using System.Linq.Expressions;

public sealed class {{item}}{{entity}}Specification : Specification<{{entity}}>
{
    // TODO: the rule "{{item|lower}}".
    public override Expression<Func<{{entity}}, bool>> ToExpression() => candidate => candidate.{{item}};
}
