using System;
using System.Workflow.Activities;

namespace Contoso.Orders.Activities
{
    /// <summary>
    /// Data of the local service's events. Serializable: the runtime queues it for the workflow
    /// instance, which may be persisted (unloaded) when the event arrives.
    /// </summary>
    [Serializable]
    public class OrderEventArgs : ExternalDataEventArgs
    {
        private readonly string orderId;
        private readonly string comment;

        public OrderEventArgs(Guid instanceId, string orderId, string comment)
            : base(instanceId)
        {
            this.orderId = orderId;
            this.comment = comment;
        }

        public string OrderId
        {
            get { return orderId; }
        }

        public string Comment
        {
            get { return comment; }
        }
    }
}
