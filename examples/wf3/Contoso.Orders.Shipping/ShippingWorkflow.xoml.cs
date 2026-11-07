using System;
using System.Workflow.Activities;

namespace Contoso.Orders.Shipping
{
    /// <summary>
    /// Code-beside of ShippingWorkflow.xoml: the members and handlers the XOML binds to. The
    /// activities themselves (and their fields) are declared by the XOML, compiled by the WF
    /// compiler into the other half of this partial class.
    /// </summary>
    public partial class ShippingWorkflow : SequentialWorkflowActivity
    {
        private string orderId;
        private bool express;
        private string carrier;
        private int polls;
        private bool pickedUp;

        public string OrderId
        {
            get { return orderId; }
            set { orderId = value; }
        }

        public bool Express
        {
            get { return express; }
            set { express = value; }
        }

        public string Carrier
        {
            get { return carrier; }
        }

        private void PackItems(object sender, EventArgs e)
        {
            Console.WriteLine("Packing order {0}", orderId);
        }

        private void IsExpress(object sender, ConditionalEventArgs e)
        {
            e.Result = express;
        }

        private void BookExpress(object sender, EventArgs e)
        {
            carrier = "Express";
        }

        private void BookStandard(object sender, EventArgs e)
        {
            carrier = "Standard";
        }

        private void NotPickedUp(object sender, ConditionalEventArgs e)
        {
            e.Result = !pickedUp;
        }

        private void CheckPickup(object sender, EventArgs e)
        {
            polls++;
            pickedUp = polls >= 3;
        }
    }
}
