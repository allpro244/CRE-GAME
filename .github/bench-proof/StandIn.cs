// A stand-in for the game: answers the benchmark launcher as godot/bench.gd does, with no city. BW_STANDIN says how it
// behaves: normal, hang:<part> or crash:<part>.
using System; using System.Collections.Generic; using System.Diagnostics; using System.Drawing; using System.IO;
using System.Runtime.InteropServices; using System.Text; using System.Threading; using System.Windows.Forms;
class StandIn : Form {
  [DllImport("kernel32.dll")] static extern void RaiseException(uint c, uint f, uint n, IntPtr a);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  static string output = ""; static string[] parts = {}; static string mode = Environment.GetEnvironmentVariable("BW_STANDIN") ?? "normal";
  static List<string> done = new List<string>(), clicks = new List<string>(); static string extra = "";
  static volatile int downs, ups;
  static bool Front() { uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid); return pid == Process.GetCurrentProcess().Id; }
  static void Put(string path, string text) { File.WriteAllText(path + ".tmp", text); if (File.Exists(path)) File.Delete(path); File.Move(path + ".tmp", path); }
  static void Save(bool finished) {
    Put(output, "{\"finished\":" + (finished ? "true" : "false") + ",\"page\":{\"parts\":[" + string.Join(",", done) + "],\"clicks\":[" + string.Join(",", clicks) + "]" + extra + "}}");
  }
  static void Part(string name, Action body) {
    Put(output + ".part", name); Console.WriteLine("BENCH part " + name);
    if (mode == "hang:" + name) { form.BeginInvoke((Action)(() => Thread.Sleep(Timeout.Infinite))); Thread.Sleep(Timeout.Infinite); }
    if (mode == "crash:" + name || (mode == "once:" + name && parts.Length > 1)) { Thread.Sleep(2000); RaiseException(0xC0000005, 1, 0, IntPtr.Zero); }
    body(); done.Add("{\"name\":\"" + name + "\",\"secs\":3}"); Save(false);
  }
  static StandIn form;
  static void Script() {
    // a process that outlives the game and holds its log open, as the web view's do
    Process.Start(new ProcessStartInfo("ping.exe", "-n 600 127.0.0.1") { UseShellExecute = false });
    Thread.Sleep(3000);
    Part("start", () => Thread.Sleep(3000));
    foreach (var name in parts) Part(name, () => {
      // another program opens over the game: the launcher has to bring the game back
      Process.Start("notepad.exe"); Thread.Sleep(9000);
      extra += ",\"front_after_" + name + "\":" + (Front() ? "true" : "false");
      if (name != "clicks") return;
      for (int i = 1; i <= 25; i++) {
        if (i == 12) { Process.Start("notepad.exe"); Thread.Sleep(1500); }
        int d = downs, u = ups; Point at = Point.Empty;
        form.Invoke((Action)(() => at = form.PointToScreen(new Point(100 + i * 20, 200 + i * 5))));
        Put(output + ".click", i + " " + at.X + " " + at.Y + " 50 0.5 0.5");
        var w = Stopwatch.StartNew(); while (ups == u && w.ElapsedMilliseconds < 12000) Thread.Sleep(5);
        clicks.Add("{\"id\":" + i + ",\"downs\":" + (downs - d) + ",\"ups\":" + (ups - u) + ",\"hit\":" + (last == new Point(100 + i * 20, 200 + i * 5) ? "true" : "false") + "}");
      }
    });
    Save(true); if (mode == "lose") File.Delete(output.Replace(".json", ".clicks.csv")); Put(output + ".part", "done"); Thread.Sleep(1000); Environment.Exit(0);
  }
  static Point last;
  [STAThread] static void Main(string[] a) {
    foreach (var s in a) { if (s.StartsWith("--pcbench-out=")) output = s.Substring(14); if (s.StartsWith("--pcbench-parts=")) parts = s.Substring(16).Split(','); }
    form = new StandIn { Text = "Stand-in", WindowState = FormWindowState.Maximized };
    form.MouseDown += (o, e) => { downs++; last = e.Location; }; form.MouseUp += (o, e) => ups++;
    form.Shown += (o, e) => new Thread(Script) { IsBackground = true }.Start();
    Application.Run(form);
  }
}
