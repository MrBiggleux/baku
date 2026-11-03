using System.Windows;

namespace Tool
{
    public partial class MainWindow : Window
    {
        public MainWindow()
        {
            InitializeComponent();
            Greeting.Text = "Hello from WPF";
        }
    }
}
