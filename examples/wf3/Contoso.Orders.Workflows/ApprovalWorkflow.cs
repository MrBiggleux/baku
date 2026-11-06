using System;
using System.Workflow.Activities;
using Contoso.Orders.Activities;

namespace Contoso.Orders.Workflows
{
    /// <summary>
    /// State machine of a manager's review (code only): waits in WaitingForReview for an
    /// approval, a rejection or a cancellation, sends a reminder every day, and ends in
    /// Completed. Driven by the local service IOrderService.
    /// </summary>
    public sealed partial class ApprovalWorkflow : StateMachineWorkflowActivity
    {
        private string orderId;
        private decimal total;
        private string outcome = "Pending";
        private int reminders;

        public ApprovalWorkflow()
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

        public string Outcome
        {
            get { return outcome; }
        }

        private void OnApproved(object sender, ExternalDataEventArgs e)
        {
            outcome = "Approved: " + ((OrderEventArgs)e).Comment;
        }

        private void OnRejected(object sender, ExternalDataEventArgs e)
        {
            outcome = "Rejected: " + ((OrderEventArgs)e).Comment;
        }

        private void OnCancelled(object sender, ExternalDataEventArgs e)
        {
            outcome = "Cancelled by the customer";
        }

        private void CountReminder(object sender, EventArgs e)
        {
            reminders++;
            Console.WriteLine("Reminder {0} for order {1}", reminders, orderId);
        }

        private void PrepareNotification(object sender, EventArgs e)
        {
            Console.WriteLine("Order {0}: {1}", orderId, outcome);
        }
    }
}
