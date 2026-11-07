using System;
using System.Workflow.Activities;

namespace Contoso.Orders.Activities
{
    /// <summary>
    /// Local service between the host and the workflows: the workflows call its methods
    /// (CallExternalMethodActivity) and wait for its events (HandleExternalEventActivity).
    /// </summary>
    [ExternalDataExchange]
    public interface IOrderService
    {
        /// <summary>A manager approved the order.</summary>
        event EventHandler<OrderEventArgs> OrderApproved;

        /// <summary>A manager rejected the order.</summary>
        event EventHandler<OrderEventArgs> OrderRejected;

        /// <summary>The customer cancelled the order.</summary>
        event EventHandler<OrderEventArgs> OrderCancelled;

        /// <summary>Tells the customer where their order stands.</summary>
        void NotifyCustomer(string orderId, string status);

        /// <summary>Asks a manager to review the order.</summary>
        void RequestApproval(string orderId, decimal total);
    }
}
