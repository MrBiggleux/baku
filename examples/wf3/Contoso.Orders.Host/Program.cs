using System;
using System.Collections.Generic;
using System.Configuration;
using System.Threading;
using System.Workflow.Activities;
using System.Workflow.Runtime;
using System.Workflow.Runtime.Hosting;
using System.Workflow.Runtime.Tracking;
using Contoso.Orders.Shipping;
using Contoso.Orders.Workflows;

namespace Contoso.Orders.Host
{
    /// <summary>
    /// Console host of the order workflows: one WorkflowRuntime (configured by the WorkflowRuntime
    /// section of App.config: the scheduler) with SQL persistence (instances idle on a Delay or an
    /// event are unloaded to the database), SQL tracking and the local service.
    /// </summary>
    internal static class Program
    {
        private static void Main(string[] args)
        {
            ConnectionStringSettings store = ConfigurationManager.ConnectionStrings["WorkflowStore"];
            using (WorkflowRuntime runtime = new WorkflowRuntime("WorkflowRuntime"))
            {
                runtime.AddService(new SqlWorkflowPersistenceService(
                    store.ConnectionString, true, TimeSpan.FromMinutes(5), TimeSpan.FromSeconds(30)));
                runtime.AddService(new SqlTrackingService(store.ConnectionString));

                ExternalDataExchangeService exchange = new ExternalDataExchangeService();
                runtime.AddService(exchange);
                OrderService orders = new OrderService();
                exchange.AddService(orders);

                AutoResetEvent finished = new AutoResetEvent(false);
                runtime.WorkflowCompleted += delegate(object sender, WorkflowCompletedEventArgs e)
                {
                    object status;
                    e.OutputParameters.TryGetValue("Status", out status);
                    Console.WriteLine("Workflow {0} completed: {1}", e.WorkflowInstance.InstanceId, status);
                    finished.Set();
                };
                runtime.WorkflowTerminated += delegate(object sender, WorkflowTerminatedEventArgs e)
                {
                    Console.WriteLine("Workflow {0} terminated: {1}", e.WorkflowInstance.InstanceId, e.Exception.Message);
                    finished.Set();
                };
                runtime.StartRuntime();

                Dictionary<string, object> order = new Dictionary<string, object>();
                order["OrderId"] = "SO-1001";
                order["Total"] = 1250m;
                order["ItemCount"] = 3;
                WorkflowInstance instance = runtime.CreateWorkflow(typeof(OrderWorkflow), order);
                instance.Start();
                orders.Approve(instance.InstanceId, "SO-1001", "Regular customer");
                finished.WaitOne();

                Dictionary<string, object> shipment = new Dictionary<string, object>();
                shipment["OrderId"] = "SO-1001";
                shipment["Express"] = true;
                runtime.CreateWorkflow(typeof(ShippingWorkflow), shipment).Start();
                finished.WaitOne();

                runtime.StopRuntime();
            }
        }
    }
}
