namespace Legacy.Properties {
    internal class Strings {
        private static global::System.Resources.ResourceManager resourceMan;
        internal static global::System.Resources.ResourceManager ResourceManager {
            get { return resourceMan ?? (resourceMan = new global::System.Resources.ResourceManager("Legacy.Properties.Strings", typeof(Strings).Assembly)); }
        }
        internal static string Hello { get { return ResourceManager.GetString("Hello"); } }
    }
}
