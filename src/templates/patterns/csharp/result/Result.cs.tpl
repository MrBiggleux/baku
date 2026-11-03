using System;

/// <summary>The outcome of an operation without a value: success, or an <see cref="{{error}}"/>.</summary>
public class {{name}}
{
    private readonly {{error}}{{?}} _error;

    protected {{name}}({{error}}{{?}} error)
    {
        _error = error;
    }

    public bool IsSuccess => _error is null;

    public bool IsFailure => !IsSuccess;

    /// <summary>The error of a failure (throws on a success).</summary>
    public {{error}} Error => _error ?? throw new InvalidOperationException("A success has no error.");

    public static {{name}} Success() => new {{name}}(null);

    public static {{name}} Failure({{error}} error) => new {{name}}(error ?? throw new ArgumentNullException(nameof(error)));

    public static {{name}}<T> Success<T>(T value) => {{name}}<T>.Success(value);
}

/// <summary>The outcome of an operation: a <typeparamref name="T"/>, or an <see cref="{{error}}"/>.</summary>
public sealed class {{name}}<T> : {{name}}
{
    private readonly T _value;

    private {{name}}(T value, {{error}}{{?}} error)
        : base(error)
    {
        _value = value;
    }

    /// <summary>The value of a success (throws on a failure).</summary>
    public T Value => IsSuccess ? _value : throw new InvalidOperationException("A failure has no value.");

    public static {{name}}<T> Success(T value) => new {{name}}<T>(value, null);

    public static new {{name}}<T> Failure({{error}} error) =>
        new {{name}}<T>(default{{!}}, error ?? throw new ArgumentNullException(nameof(error)));

    public static implicit operator {{name}}<T>(T value) => Success(value);

    public static implicit operator {{name}}<T>({{error}} error) => Failure(error);

    public TOut Match<TOut>(Func<T, TOut> onSuccess, Func<{{error}}, TOut> onFailure) =>
        IsSuccess ? onSuccess(_value) : onFailure(Error);
}
