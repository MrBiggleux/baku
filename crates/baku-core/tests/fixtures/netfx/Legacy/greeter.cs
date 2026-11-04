using System.Configuration;
using Newtonsoft.Json;
namespace Legacy
{
    public class Greeter
    {
        public string Hello(string name) => JsonConvert.SerializeObject(new { text = Properties.Strings.Hello + " " + name, app = ConfigurationManager.AppSettings["app"], enc = System.Web.HttpUtility.HtmlEncode(name) });
    }
}
