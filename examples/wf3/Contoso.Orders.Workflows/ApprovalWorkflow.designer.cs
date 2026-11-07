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
    partial class ApprovalWorkflow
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
            this.goToCompletedFromRejected = new System.Workflow.Activities.SetStateActivity();
            this.notifyRejected = new System.Workflow.Activities.CodeActivity();
            this.goToCompletedFromApproved = new System.Workflow.Activities.SetStateActivity();
            this.notifyApproved = new System.Workflow.Activities.CodeActivity();
            this.countReminder = new System.Workflow.Activities.CodeActivity();
            this.reminderDelay = new System.Workflow.Activities.DelayActivity();
            this.goToCompletedFromWaiting = new System.Workflow.Activities.SetStateActivity();
            this.handleCancelled = new System.Workflow.Activities.HandleExternalEventActivity();
            this.goToRejected = new System.Workflow.Activities.SetStateActivity();
            this.handleRejected = new System.Workflow.Activities.HandleExternalEventActivity();
            this.goToApproved = new System.Workflow.Activities.SetStateActivity();
            this.handleApproved = new System.Workflow.Activities.HandleExternalEventActivity();
            this.requestReview = new System.Workflow.Activities.CallExternalMethodActivity();
            this.rejectedInitialization = new System.Workflow.Activities.StateInitializationActivity();
            this.approvedInitialization = new System.Workflow.Activities.StateInitializationActivity();
            this.onReminder = new System.Workflow.Activities.EventDrivenActivity();
            this.onCancelled = new System.Workflow.Activities.EventDrivenActivity();
            this.onRejected = new System.Workflow.Activities.EventDrivenActivity();
            this.onApproved = new System.Workflow.Activities.EventDrivenActivity();
            this.waitingInitialization = new System.Workflow.Activities.StateInitializationActivity();
            this.Completed = new System.Workflow.Activities.StateActivity();
            this.Rejected = new System.Workflow.Activities.StateActivity();
            this.Approved = new System.Workflow.Activities.StateActivity();
            this.WaitingForReview = new System.Workflow.Activities.StateActivity();
            //
            // goToCompletedFromRejected
            //
            this.goToCompletedFromRejected.Name = "goToCompletedFromRejected";
            this.goToCompletedFromRejected.TargetStateName = "Completed";
            //
            // notifyRejected
            //
            this.notifyRejected.Name = "notifyRejected";
            this.notifyRejected.ExecuteCode += new System.EventHandler(this.PrepareNotification);
            //
            // goToCompletedFromApproved
            //
            this.goToCompletedFromApproved.Name = "goToCompletedFromApproved";
            this.goToCompletedFromApproved.TargetStateName = "Completed";
            //
            // notifyApproved
            //
            this.notifyApproved.Name = "notifyApproved";
            this.notifyApproved.ExecuteCode += new System.EventHandler(this.PrepareNotification);
            //
            // countReminder
            //
            this.countReminder.Name = "countReminder";
            this.countReminder.ExecuteCode += new System.EventHandler(this.CountReminder);
            //
            // reminderDelay
            //
            this.reminderDelay.Name = "reminderDelay";
            this.reminderDelay.TimeoutDuration = System.TimeSpan.Parse("1.00:00:00");
            //
            // goToCompletedFromWaiting
            //
            this.goToCompletedFromWaiting.Name = "goToCompletedFromWaiting";
            this.goToCompletedFromWaiting.TargetStateName = "Completed";
            //
            // handleCancelled
            //
            this.handleCancelled.EventName = "OrderCancelled";
            this.handleCancelled.InterfaceType = typeof(Contoso.Orders.Activities.IOrderService);
            this.handleCancelled.Name = "handleCancelled";
            this.handleCancelled.Invoked += new System.EventHandler<System.Workflow.Activities.ExternalDataEventArgs>(this.OnCancelled);
            //
            // goToRejected
            //
            this.goToRejected.Name = "goToRejected";
            this.goToRejected.TargetStateName = "Rejected";
            //
            // handleRejected
            //
            this.handleRejected.EventName = "OrderRejected";
            this.handleRejected.InterfaceType = typeof(Contoso.Orders.Activities.IOrderService);
            this.handleRejected.Name = "handleRejected";
            this.handleRejected.Invoked += new System.EventHandler<System.Workflow.Activities.ExternalDataEventArgs>(this.OnRejected);
            //
            // goToApproved
            //
            this.goToApproved.Name = "goToApproved";
            this.goToApproved.TargetStateName = "Approved";
            //
            // handleApproved
            //
            this.handleApproved.EventName = "OrderApproved";
            this.handleApproved.InterfaceType = typeof(Contoso.Orders.Activities.IOrderService);
            this.handleApproved.Name = "handleApproved";
            this.handleApproved.Invoked += new System.EventHandler<System.Workflow.Activities.ExternalDataEventArgs>(this.OnApproved);
            //
            // requestReview
            //
            this.requestReview.InterfaceType = typeof(Contoso.Orders.Activities.IOrderService);
            this.requestReview.MethodName = "RequestApproval";
            this.requestReview.Name = "requestReview";
            activitybind1.Name = "ApprovalWorkflow";
            activitybind1.Path = "OrderId";
            workflowparameterbinding1.ParameterName = "orderId";
            workflowparameterbinding1.SetBinding(System.Workflow.ComponentModel.WorkflowParameterBinding.ValueProperty, ((System.Workflow.ComponentModel.ActivityBind)(activitybind1)));
            activitybind2.Name = "ApprovalWorkflow";
            activitybind2.Path = "Total";
            workflowparameterbinding2.ParameterName = "total";
            workflowparameterbinding2.SetBinding(System.Workflow.ComponentModel.WorkflowParameterBinding.ValueProperty, ((System.Workflow.ComponentModel.ActivityBind)(activitybind2)));
            this.requestReview.ParameterBindings.Add(workflowparameterbinding1);
            this.requestReview.ParameterBindings.Add(workflowparameterbinding2);
            //
            // rejectedInitialization
            //
            this.rejectedInitialization.Activities.Add(this.notifyRejected);
            this.rejectedInitialization.Activities.Add(this.goToCompletedFromRejected);
            this.rejectedInitialization.Name = "rejectedInitialization";
            //
            // approvedInitialization
            //
            this.approvedInitialization.Activities.Add(this.notifyApproved);
            this.approvedInitialization.Activities.Add(this.goToCompletedFromApproved);
            this.approvedInitialization.Name = "approvedInitialization";
            //
            // onReminder
            //
            this.onReminder.Activities.Add(this.reminderDelay);
            this.onReminder.Activities.Add(this.countReminder);
            this.onReminder.Name = "onReminder";
            //
            // onCancelled
            //
            this.onCancelled.Activities.Add(this.handleCancelled);
            this.onCancelled.Activities.Add(this.goToCompletedFromWaiting);
            this.onCancelled.Name = "onCancelled";
            //
            // onRejected
            //
            this.onRejected.Activities.Add(this.handleRejected);
            this.onRejected.Activities.Add(this.goToRejected);
            this.onRejected.Name = "onRejected";
            //
            // onApproved
            //
            this.onApproved.Activities.Add(this.handleApproved);
            this.onApproved.Activities.Add(this.goToApproved);
            this.onApproved.Name = "onApproved";
            //
            // waitingInitialization
            //
            this.waitingInitialization.Activities.Add(this.requestReview);
            this.waitingInitialization.Name = "waitingInitialization";
            //
            // Completed
            //
            this.Completed.Name = "Completed";
            //
            // Rejected
            //
            this.Rejected.Activities.Add(this.rejectedInitialization);
            this.Rejected.Name = "Rejected";
            //
            // Approved
            //
            this.Approved.Activities.Add(this.approvedInitialization);
            this.Approved.Name = "Approved";
            //
            // WaitingForReview
            //
            this.WaitingForReview.Activities.Add(this.waitingInitialization);
            this.WaitingForReview.Activities.Add(this.onApproved);
            this.WaitingForReview.Activities.Add(this.onRejected);
            this.WaitingForReview.Activities.Add(this.onCancelled);
            this.WaitingForReview.Activities.Add(this.onReminder);
            this.WaitingForReview.Name = "WaitingForReview";
            //
            // ApprovalWorkflow
            //
            this.Activities.Add(this.WaitingForReview);
            this.Activities.Add(this.Approved);
            this.Activities.Add(this.Rejected);
            this.Activities.Add(this.Completed);
            this.CompletedStateName = "Completed";
            this.DynamicUpdateCondition = null;
            this.InitialStateName = "WaitingForReview";
            this.Name = "ApprovalWorkflow";
            this.CanModifyActivities = false;
        }

        #endregion

        private StateActivity WaitingForReview;
        private StateActivity Approved;
        private StateActivity Rejected;
        private StateActivity Completed;
        private StateInitializationActivity waitingInitialization;
        private StateInitializationActivity approvedInitialization;
        private StateInitializationActivity rejectedInitialization;
        private EventDrivenActivity onApproved;
        private EventDrivenActivity onRejected;
        private EventDrivenActivity onCancelled;
        private EventDrivenActivity onReminder;
        private CallExternalMethodActivity requestReview;
        private HandleExternalEventActivity handleApproved;
        private HandleExternalEventActivity handleRejected;
        private HandleExternalEventActivity handleCancelled;
        private DelayActivity reminderDelay;
        private CodeActivity countReminder;
        private SetStateActivity goToApproved;
        private SetStateActivity goToRejected;
        private SetStateActivity goToCompletedFromWaiting;
        private CodeActivity notifyApproved;
        private SetStateActivity goToCompletedFromApproved;
        private CodeActivity notifyRejected;
        private SetStateActivity goToCompletedFromRejected;
    }
}
