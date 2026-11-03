/*
 * Demo files of the diagrams (issue #54), in Contoso.Shop: the service that places the orders
 * (`OrderService.PlaceOrder`, the subject of the usage diagram) and the controller that calls it.
 * Fictitious code; listed in demoData.ts, contents in demoFiles.ts.
 */

export const ORDER_SERVICE_CS = `namespace Contoso.Shop.Domain.Orders;

/// <summary>Places the orders of the customers: lines, checks, then the repository.</summary>
public sealed class OrderService(IOrderRepository orders)
{
    public async Task<Order> PlaceOrder(
        Guid customerId,
        IReadOnlyList<OrderLineRequest> lines,
        CancellationToken cancellationToken)
    {
        var order = Order.Create(customerId);
        foreach (var line in lines)
            order.AddLine(line.ProductId, line.Quantity, line.UnitPrice);
        order.Place();
        await orders.AddAsync(order, cancellationToken);
        return order;
    }

    public Task<Order> Reorder(Order previous, CancellationToken cancellationToken) =>
        PlaceOrder(
            previous.CustomerId,
            previous.Lines.Select(l => new OrderLineRequest(l.ProductId, l.Quantity, l.UnitPrice)).ToList(),
            cancellationToken);
}

public sealed record OrderLineRequest(Guid ProductId, int Quantity, decimal UnitPrice);
`;

export const CHECKOUT_CONTROLLER_CS = `using Contoso.Shop.Domain.Orders;
using Microsoft.AspNetCore.Mvc;

namespace Contoso.Shop.Api.Controllers;

[ApiController]
[Route("api/checkout")]
public sealed class CheckoutController(OrderService service) : ControllerBase
{
    [HttpPost]
    public async Task<ActionResult<Order>> Checkout(CheckoutRequest request, CancellationToken cancellationToken)
    {
        var order = await service.PlaceOrder(request.CustomerId, request.Lines, cancellationToken);
        return Created($"/api/orders/{order.Id}", order);
    }

    [HttpPost("{id:guid}/again")]
    public async Task<ActionResult<Order>> Again(
        Guid id,
        [FromServices] IOrderRepository orders,
        CancellationToken cancellationToken)
    {
        var previous = await orders.FindAsync(id, cancellationToken);
        if (previous is null)
            return NotFound();
        return Ok(await service.Reorder(previous, cancellationToken));
    }
}

public sealed record CheckoutRequest(Guid CustomerId, IReadOnlyList<OrderLineRequest> Lines);
`;
