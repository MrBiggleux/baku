using System;
using System.Linq.Expressions;

/// <summary>
/// A rule on <typeparamref name="T"/>, as an expression (for LINQ to Entities) and as a test
/// (in memory); rules combine with <see cref="And"/>, <see cref="Or"/> and <see cref="Not"/>.
/// </summary>
public abstract class Specification<T>
{
    private Func<T, bool>{{?}} _compiled;

    public abstract Expression<Func<T, bool>> ToExpression();

    public bool IsSatisfiedBy(T candidate) => (_compiled ??= ToExpression().Compile())(candidate);

    public Specification<T> And(Specification<T> other) => new Combined(this, other, Expression.AndAlso);

    public Specification<T> Or(Specification<T> other) => new Combined(this, other, Expression.OrElse);

    public Specification<T> Not() => new Negated(this);

    private sealed class Combined : Specification<T>
    {
        private readonly Specification<T> _left;
        private readonly Specification<T> _right;
        private readonly Func<Expression, Expression, BinaryExpression> _join;

        public Combined(Specification<T> left, Specification<T> right, Func<Expression, Expression, BinaryExpression> join)
        {
            _left = left;
            _right = right ?? throw new ArgumentNullException(nameof(right));
            _join = join;
        }

        public override Expression<Func<T, bool>> ToExpression()
        {
            var left = _left.ToExpression();
            var right = _right.ToExpression();
            var parameter = left.Parameters[0];
            var body = new ParameterReplacer(right.Parameters[0], parameter).Visit(right.Body);
            return Expression.Lambda<Func<T, bool>>(_join(left.Body, body), parameter);
        }
    }

    private sealed class Negated : Specification<T>
    {
        private readonly Specification<T> _inner;

        public Negated(Specification<T> inner)
        {
            _inner = inner;
        }

        public override Expression<Func<T, bool>> ToExpression()
        {
            var inner = _inner.ToExpression();
            return Expression.Lambda<Func<T, bool>>(Expression.Not(inner.Body), inner.Parameters);
        }
    }

    private sealed class ParameterReplacer : ExpressionVisitor
    {
        private readonly ParameterExpression _from;
        private readonly ParameterExpression _to;

        public ParameterReplacer(ParameterExpression from, ParameterExpression to)
        {
            _from = from;
            _to = to;
        }

        protected override Expression VisitParameter(ParameterExpression node) =>
            node == _from ? _to : base.VisitParameter(node);
    }
}
