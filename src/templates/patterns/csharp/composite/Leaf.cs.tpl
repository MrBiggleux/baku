public sealed class {{leaf}} : {{component}}
{
    private readonly long _size;

    public {{leaf}}(string name, long size)
        : base(name)
    {
        _size = size;
    }

    public override long Size() => _size;
}
