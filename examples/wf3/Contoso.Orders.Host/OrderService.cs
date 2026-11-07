using System;
using Contoso.Orders.Activities;

namespace Contoso.Orders.Host
{
    /// <summary>
    /// The host's implementation of the local service: raises the events the workflows wait
    /// for (the runtime delivers them to the instance named by InstanceId).
    /// </summary>
    internal sealed class OrderService : IOrderService
    {
        public event EventHandler<OrderEventArgs> OrderApproved;
        public event EventHandler<OrderEventArgs> OrderRejected;
        public event EventHandler<OrderEventArgs> OrderCancelled;

        public void NotifyCustomer(string orderId, string status)
        {
            Console.WriteLine("To the customer of {0}: {1}", orderId, status);
        }

        public void RequestApproval(string orderId, decimal total)
        {
            Console.WriteLine("Approval requested for {0} ({1:C})", orderId, total);
        }

        public void Approve(Guid instanceId, string orderId, string comment)
        {
            Raise(OrderApproved, instanceId, orderId, comment);
        }

        public void Reject(Guid instanceId, string orderId, string comment)
        {
            Raise(OrderRejected, instanceId, orderId, comment);
        }

        public void Cancel(Guid instanceId, string orderId)
        {
            Raise(OrderCancelled, instanceId, orderId, null);
        }

        private static void Raise(EventHandler<OrderEventArgs> handler, Guid instanceId, string orderId, string comment)
        {
            if (handler != null)
                handler(null, new OrderEventArgs(instanceId, orderId, comment));
        }
    }
}
