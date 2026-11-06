using System;
using System.Workflow.Activities;
using System.Workflow.ComponentModel;
using Contoso.Orders.Activities;

namespace Contoso.Orders.Workflows
{
    /// <summary>
    /// Sequential workflow of an order, written by the workflow designer (code only, no XOML):
    /// validates the order, applies the discount policy (OrderWorkflow.rules), asks a manager
    /// for large orders and waits for the answer (or a timeout), picks the items one by one,
    /// then invoices and notifies the customer in parallel.
    /// </summary>
    public sealed partial class OrderWorkflow : SequentialWorkflowActivity
    {
        // Parameters of the workflow (CreateWorkflow's dictionary sets the public properties).
        private string orderId;
        private decimal total;
        private int itemCount;

        // State used by the rules and the conditions.
        private double discount;
        private int pendingItems;
        private string status = "Received";
        private string managerComment;

        public OrderWorkflow()
        {
            InitializeComponent();
        }

        public string OrderId
        {
            get { return orderId; }
            set { orderId = value; }
        }

        public decimal Total
        {
            get { return total; }
            set { total = value; }
        }

        public int ItemCount
        {
            get { return itemCount; }
            set { itemCount = value; }
        }

        public double Discount
        {
            get { return discount; }
        }

        public string Status
        {
            get { return status; }
        }

        private void ValidateOrder(object sender, EventArgs e)
        {
            if (string.IsNullOrEmpty(orderId))
                throw new InvalidOperationException("An order needs an identifier.");
            if (itemCount <= 0)
                throw new InvalidOperationException("An order needs at least one item.");
            pendingItems = itemCount;
        }

        private void AutoApprove(object sender, EventArgs e)
        {
            status = "Approved";
        }

        private void OnApproved(object sender, ExternalDataEventArgs e)
        {
            status = "Approved";
            managerComment = ((OrderEventArgs)e).Comment;
        }

        private void OnRejected(object sender, ExternalDataEventArgs e)
        {
            status = "Rejected";
            managerComment = ((OrderEventArgs)e).Comment;
        }

        private void MarkTimedOut(object sender, EventArgs e)
        {
            status = "Approval timed out";
        }

        private void HasPendingItems(object sender, ConditionalEventArgs e)
        {
            e.Result = status == "Approved" && pendingItems > 0;
        }

        private void PickNextItem(object sender, EventArgs e)
        {
            pendingItems--;
        }

        private void CreateInvoice(object sender, EventArgs e)
        {
            decimal amount = total * (decimal)(1 - discount);
            Console.WriteLine("Invoice for {0}: {1:C} ({2})", orderId, amount, managerComment ?? "no comment");
        }
    }
}
