using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Workflow.ComponentModel;

namespace Contoso.Orders.Activities
{
    /// <summary>
    /// Custom activity: writes an audit line for the order the workflow is handling. Its
    /// properties are dependency properties, so XOML and the designer can bind them
    /// (ActivityBind) to members of the workflow.
    /// </summary>
    [Description("Writes an audit line for the current order.")]
    public partial class AuditActivity : Activity
    {
        public static readonly DependencyProperty MessageProperty =
            DependencyProperty.Register("Message", typeof(string), typeof(AuditActivity));

        public static readonly DependencyProperty OrderIdProperty =
            DependencyProperty.Register("OrderId", typeof(string), typeof(AuditActivity));

        public AuditActivity()
        {
            InitializeComponent();
        }

        [Description("Text of the audit line.")]
        [Browsable(true)]
        [DesignerSerializationVisibility(DesignerSerializationVisibility.Visible)]
        public string Message
        {
            get { return (string)GetValue(MessageProperty); }
            set { SetValue(MessageProperty, value); }
        }

        [Description("Order the line is about.")]
        [Browsable(true)]
        [DesignerSerializationVisibility(DesignerSerializationVisibility.Visible)]
        public string OrderId
        {
            get { return (string)GetValue(OrderIdProperty); }
            set { SetValue(OrderIdProperty, value); }
        }

        protected override ActivityExecutionStatus Execute(ActivityExecutionContext executionContext)
        {
            Trace.WriteLine(string.Format("[{0:u}] {1}: {2}", DateTime.UtcNow, OrderId, Message), "Audit");
            return ActivityExecutionStatus.Closed;
        }
    }
}
