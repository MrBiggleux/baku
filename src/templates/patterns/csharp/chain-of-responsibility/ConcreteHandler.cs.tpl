public sealed class {{item}}{{name}}Handler : {{name}}Handler
{
    public override bool Handle({{name}}Request request)
    {
        if (CanHandle(request))
        {
            // TODO: what the {{item|lower}} does.
            return true;
        }

        return base.Handle(request);
    }

    // TODO: when the {{item|lower}} handles the request (an amount limit, a reason…).
    private static bool CanHandle({{name}}Request request) => request.Amount <= 0m;
}
