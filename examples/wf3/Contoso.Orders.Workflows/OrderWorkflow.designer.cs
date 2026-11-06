using System;
using System.ComponentModel;
using System.ComponentModel.Design;
using System.Collections;
using System.Reflection;
using System.Workflow.ComponentModel.Compiler;
using System.Workflow.ComponentModel.Serialization;
using System.Workflow.ComponentModel;
using System.Workflow.ComponentModel.Design;
using System.Workflow.Runtime;
using System.Workflow.Activities;
using System.Workflow.Activities.Rules;

namespace Contoso.Orders.Workflows
{
    partial class OrderWorkflow
    {
        #region Designer generated code

        /// <summary>
        /// Required method for Designer support - do not modify
        /// the contents of this method with the code editor.
        /// </summary>
        [System.Diagnostics.DebuggerNonUserCode]
        private void InitializeComponent()
        {
            this.CanModifyActivities = true;
            System.Workflow.ComponentModel.ActivityBind activitybind1 = new System.Workflow.ComponentModel.ActivityBind();
            System.Workflow.ComponentModel.ActivityBind activitybind2 = new System.Workflow.ComponentModel.ActivityBind();
            System.Workflow.ComponentModel.WorkflowParameterBinding workflowparameterbinding1 = new System.Workflow.ComponentModel.WorkflowParameterBinding();
            System.Workflow.ComponentModel.WorkflowParameterBinding workflowparameterbinding2 = new System.Workflow.ComponentModel.WorkflowParameterBinding();
            System.Workflow.ComponentModel.ActivityBind activitybind3 = new System.Workflow.ComponentModel.ActivityBind();
            System.Workflow.ComponentModel.ActivityBind activitybind4 = new System.Workflow.ComponentModel.ActivityBind();
            System.Workflow.ComponentModel.WorkflowParameterBinding workflowparameterbinding3 = new System.Workflow.ComponentModel.WorkflowParameterBinding();
            System.Workflow.ComponentModel.WorkflowParameterBinding workflowparameterbinding4 = new System.Workflow.ComponentModel.WorkflowParameterBinding();
            System.Workflow.ComponentModel.ActivityBind activitybind5 = new System.Workflow.ComponentModel.ActivityBind();
            System.Workflow.Activities.CodeCondition codecondition1 = new System.Workflow.Activities.CodeCondition();
            System.Workflow.Activities.Rules.RuleConditionReference ruleconditionreference1 = new System.Workflow.Activities.Rules.RuleConditionReference();
            System.Workflow.Activities.Rules.RuleSetReference rulesetreference1 = new System.Workflow.Activities.Rules.RuleSetReference();
            this.auditCompleted = new Contoso.Orders.Activities.AuditActivity();
            this.notifyCustomer = new System.Workflow.Activities.CallExternalMethodActivity();
            this.createInvoice = new System.Workflow.Activities.CodeActivity();
            this.notifySequence = new System.Workflow.Activities.SequenceActivity();
            this.invoiceSequence = new System.Workflow.Activities.SequenceActivity();
            this.pickNextItem = new System.Workflow.Activities.CodeActivity();
            this.markTimedOut = new System.Workflow.Activities.CodeActivity();
            this.approvalTimeout = new System.Workflow.Activities.DelayActivity();
            this.handleRejected = new System.Workflow.Activities.HandleExternalEventActivity();
            this.handleApproved = new System.Workflow.Activities.HandleExternalEventActivity();
            this.timeoutBranch = new System.Workflow.Activities.EventDrivenActivity();
            this.rejectedBranch = new System.Workflow.Activities.EventDrivenActivity();
            this.approvedBranch = new System.Workflow.Activities.EventDrivenActivity();
            this.autoApprove = new System.Workflow.Activities.CodeActivity();
            this.waitForDecision = new System.Workflow.Activities.ListenActivity();
            this.requestApproval = new System.Workflow.Activities.CallExternalMethodActivity();
            this.smallOrderBranch = new System.Workflow.Activities.IfElseBranchActivity();
            this.largeOrderBranch = new System.Workflow.Activities.IfElseBranchActivity();
            this.finishOrder = new System.Workflow.Activities.ParallelActivity();
            this.settle = new System.Workflow.Activities.DelayActivity();
            this.prepareItems = new System.Workflow.Activities.WhileActivity();
            this.checkSize = new System.Workflow.Activities.IfElseActivity();
            this.applyDiscounts = new System.Workflow.Activities.PolicyActivity();
            this.validateOrder = new System.Workflow.Activities.CodeActivity();
            //
            // auditCompleted
            //
            this.auditCompleted.Message = "Order completed";
            this.auditCompleted.Name = "auditCompleted";
            activitybind1.Name = "OrderWorkflow";
            activitybind1.Path = "OrderId";
            this.auditCompleted.SetBinding(Contoso.Orders.Activities.AuditActivity.OrderIdProperty, ((System.Workflow.ComponentModel.ActivityBind)(activitybind1)));
            //
            // notifyCustomer
            //
            this.notifyCustomer.InterfaceType = typeof(Contoso.Orders.Activities.IOrderService);
            this.notifyCustomer.MethodName = "NotifyCustomer";
            this.notifyCustomer.Name = "notifyCustomer";
            activitybind2.Name = "OrderWorkflow";
            activitybind2.Path = "OrderId";
            workflowparameterbinding1.ParameterName = "orderId";
            workflowparameterbinding1.SetBinding(System.Workflow.ComponentModel.WorkflowParameterBinding.ValueProperty, ((System.Workflow.ComponentModel.ActivityBind)(activitybind2)));
            activitybind3.Name = "OrderWorkflow";
            activitybind3.Path = "Status";
            workflowparameterbinding2.ParameterName = "status";
            workflowparameterbinding2.SetBinding(System.Workflow.ComponentModel.WorkflowParameterBinding.ValueProperty, ((System.Workflow.ComponentModel.ActivityBind)(activitybind3)));
            this.notifyCustomer.ParameterBindings.Add(workflowparameterbinding1);
            this.notifyCustomer.ParameterBindings.Add(workflowparameterbinding2);
            //
            // createInvoice
            //
            this.createInvoice.Name = "createInvoice";
            this.createInvoice.ExecuteCode += new System.EventHandler(this.CreateInvoice);
            //
            // notifySequence
            //
            this.notifySequence.Activities.Add(this.notifyCustomer);
            this.notifySequence.Activities.Add(this.auditCompleted);
            this.notifySequence.Name = "notifySequence";
            //
            // invoiceSequence
            //
            this.invoiceSequence.Activities.Add(this.createInvoice);
            this.invoiceSequence.Name = "invoiceSequence";
            //
            // pickNextItem
            //
            this.pickNextItem.Name = "pickNextItem";
            this.pickNextItem.ExecuteCode += new System.EventHandler(this.PickNextItem);
            //
            // markTimedOut
            //
            this.markTimedOut.Name = "markTimedOut";
            this.markTimedOut.ExecuteCode += new System.EventHandler(this.MarkTimedOut);
            //
            // approvalTimeout
            //
            this.approvalTimeout.Name = "approvalTimeout";
            this.approvalTimeout.TimeoutDuration = System.TimeSpan.Parse("2.00:00:00");
            //
            // handleRejected
            //
            this.handleRejected.EventName = "OrderRejected";
            this.handleRejected.InterfaceType = typeof(Contoso.Orders.Activities.IOrderService);
            this.handleRejected.Name = "handleRejected";
            this.handleRejected.Invoked += new System.EventHandler<System.Workflow.Activities.ExternalDataEventArgs>(this.OnRejected);
            //
            // handleApproved
            //
            this.handleApproved.EventName = "OrderApproved";
            this.handleApproved.InterfaceType = typeof(Contoso.Orders.Activities.IOrderService);
            this.handleApproved.Name = "handleApproved";
            this.handleApproved.Invoked += new System.EventHandler<System.Workflow.Activities.ExternalDataEventArgs>(this.OnApproved);
            //
            // timeoutBranch
            //
            this.timeoutBranch.Activities.Add(this.approvalTimeout);
            this.timeoutBranch.Activities.Add(this.markTimedOut);
            this.timeoutBranch.Name = "timeoutBranch";
            //
            // rejectedBranch
            //
            this.rejectedBranch.Activities.Add(this.handleRejected);
            this.rejectedBranch.Name = "rejectedBranch";
            //
            // approvedBranch
            //
            this.approvedBranch.Activities.Add(this.handleApproved);
            this.approvedBranch.Name = "approvedBranch";
            //
            // autoApprove
            //
            this.autoApprove.Name = "autoApprove";
            this.autoApprove.ExecuteCode += new System.EventHandler(this.AutoApprove);
            //
            // waitForDecision
            //
            this.waitForDecision.Activities.Add(this.approvedBranch);
            this.waitForDecision.Activities.Add(this.rejectedBranch);
            this.waitForDecision.Activities.Add(this.timeoutBranch);
            this.waitForDecision.Name = "waitForDecision";
            //
            // requestApproval
            //
            this.requestApproval.InterfaceType = typeof(Contoso.Orders.Activities.IOrderService);
            this.requestApproval.MethodName = "RequestApproval";
            this.requestApproval.Name = "requestApproval";
            activitybind4.Name = "OrderWorkflow";
            activitybind4.Path = "OrderId";
            workflowparameterbinding3.ParameterName = "orderId";
            workflowparameterbinding3.SetBinding(System.Workflow.ComponentModel.WorkflowParameterBinding.ValueProperty, ((System.Workflow.ComponentModel.ActivityBind)(activitybind4)));
            activitybind5.Name = "OrderWorkflow";
            activitybind5.Path = "Total";
            workflowparameterbinding4.ParameterName = "total";
            workflowparameterbinding4.SetBinding(System.Workflow.ComponentModel.WorkflowParameterBinding.ValueProperty, ((System.Workflow.ComponentModel.ActivityBind)(activitybind5)));
            this.requestApproval.ParameterBindings.Add(workflowparameterbinding3);
            this.requestApproval.ParameterBindings.Add(workflowparameterbinding4);
            //
            // smallOrderBranch
            //
            this.smallOrderBranch.Activities.Add(this.autoApprove);
            this.smallOrderBranch.Name = "smallOrderBranch";
            //
            // largeOrderBranch
            //
            this.largeOrderBranch.Activities.Add(this.requestApproval);
            this.largeOrderBranch.Activities.Add(this.waitForDecision);
            ruleconditionreference1.ConditionName = "IsLargeOrder";
            this.largeOrderBranch.Condition = ruleconditionreference1;
            this.largeOrderBranch.Name = "largeOrderBranch";
            //
            // finishOrder
            //
            this.finishOrder.Activities.Add(this.invoiceSequence);
            this.finishOrder.Activities.Add(this.notifySequence);
            this.finishOrder.Name = "finishOrder";
            //
            // settle
            //
            this.settle.Name = "settle";
            this.settle.TimeoutDuration = System.TimeSpan.Parse("00:00:05");
            //
            // prepareItems
            //
            this.prepareItems.Activities.Add(this.pickNextItem);
            codecondition1.Condition += new System.EventHandler<System.Workflow.Activities.ConditionalEventArgs>(this.HasPendingItems);
            this.prepareItems.Condition = codecondition1;
            this.prepareItems.Name = "prepareItems";
            //
            // checkSize
            //
            this.checkSize.Activities.Add(this.largeOrderBranch);
            this.checkSize.Activities.Add(this.smallOrderBranch);
            this.checkSize.Name = "checkSize";
            //
            // applyDiscounts
            //
            this.applyDiscounts.Name = "applyDiscounts";
            rulesetreference1.RuleSetName = "DiscountPolicy";
            this.applyDiscounts.RuleSetReference = rulesetreference1;
            //
            // validateOrder
            //
            this.validateOrder.Name = "validateOrder";
            this.validateOrder.ExecuteCode += new System.EventHandler(this.ValidateOrder);
            //
            // OrderWorkflow
            //
            this.Activities.Add(this.validateOrder);
            this.Activities.Add(this.applyDiscounts);
            this.Activities.Add(this.checkSize);
            this.Activities.Add(this.prepareItems);
            this.Activities.Add(this.settle);
            this.Activities.Add(this.finishOrder);
            this.Name = "OrderWorkflow";
            this.CanModifyActivities = false;
        }

        #endregion

        private CodeActivity validateOrder;
        private PolicyActivity applyDiscounts;
        private IfElseActivity checkSize;
        private IfElseBranchActivity largeOrderBranch;
        private IfElseBranchActivity smallOrderBranch;
        private CallExternalMethodActivity requestApproval;
        private ListenActivity waitForDecision;
        private EventDrivenActivity approvedBranch;
        private EventDrivenActivity rejectedBranch;
        private EventDrivenActivity timeoutBranch;
        private HandleExternalEventActivity handleApproved;
        private HandleExternalEventActivity handleRejected;
        private DelayActivity approvalTimeout;
        private CodeActivity markTimedOut;
        private CodeActivity autoApprove;
        private WhileActivity prepareItems;
        private CodeActivity pickNextItem;
        private DelayActivity settle;
        private ParallelActivity finishOrder;
        private SequenceActivity invoiceSequence;
        private CodeActivity createInvoice;
        private SequenceActivity notifySequence;
        private CallExternalMethodActivity notifyCustomer;
        private Contoso.Orders.Activities.AuditActivity auditCompleted;
    }
}
