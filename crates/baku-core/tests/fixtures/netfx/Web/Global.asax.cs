using System;
using System.Web;

namespace Web
{
    public class MvcApplication : HttpApplication
    {
        protected void Application_Start()
        {
            var greeting = new Legacy.Greeter().Hello("web");
            Application["greeting"] = HttpUtility.HtmlEncode(greeting);
        }
    }
}
