// Orrery's desktop window: a native Windows window that hosts the app with WebView2 (the web engine
// built into Windows 10/11), so Orrery runs as its own app instead of a browser tab.
//   OrreryWindow.exe --url http://127.0.0.1:PORT --data <folder>
// Exit code 3 = the WebView2 runtime is missing (Orrery then falls back to the browser).
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

static class Program
{
    [STAThread]
    static int Main(string[] args)
    {
        string url = null, data = null;
        for (int i = 0; i + 1 < args.Length; i++)
        {
            if (args[i] == "--url") url = args[i + 1];
            if (args[i] == "--data") data = args[i + 1];
        }
        if (url == null && args.Length == 0)
        {   // double-clicked: start Orrery's engine (orrery-core.exe, next to this file) without a console.
            // The engine opens this program again with --url as the window, or asks a running Orrery for one.
            string core = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "orrery-core.exe");
            if (!File.Exists(core)) { MessageBox.Show("orrery-core.exe is missing. Keep all of Orrery's files together in one folder.", "Orrery"); return 1; }
            var psi = new System.Diagnostics.ProcessStartInfo(core) { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = AppDomain.CurrentDomain.BaseDirectory };
            System.Diagnostics.Process.Start(psi);
            return 0;
        }
        if (url == null || !url.StartsWith("http://127.0.0.1:")) return 2; // only ever shows the local app
        if (data == null) data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Orrery");
        try { CoreWebView2Environment.GetAvailableBrowserVersionString(); }
        catch (Exception) { return 3; }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new MainForm(url, data));
        return 0;
    }
}

class MainForm : Form
{
    // ---- frameless window: Orrery draws its own title bar; Windows still handles move, snap and resize ----
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("dwmapi.dll")] static extern int DwmExtendFrameIntoClientArea(IntPtr h, ref MARGINS m);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int value, int size);
    [StructLayout(LayoutKind.Sequential)] struct MARGINS { public int l, r, t, b; }
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int left, top, right, bottom; }
    const int WM_NCCALCSIZE = 0x83, WM_NCLBUTTONDOWN = 0xA1, HTCAPTION = 2;

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        var m = new MARGINS { l = 0, r = 0, t = 1, b = 0 }; // keeps the drop shadow and Windows 11 rounded corners
        try { DwmExtendFrameIntoClientArea(Handle, ref m); } catch (Exception) { }
        try { int dark = 1; DwmSetWindowAttribute(Handle, 20, ref dark, 4); } catch (Exception) { }          // dark mode
        try { int border = 0x00261C16; DwmSetWindowAttribute(Handle, 34, ref border, 4); } catch (Exception) { } // border colour (0x00BBGGRR)
        SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, 0x0027); // SWP_FRAMECHANGED | NOMOVE | NOSIZE | NOZORDER
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_NCCALCSIZE && m.WParam != IntPtr.Zero && FormBorderStyle != FormBorderStyle.None)
        {
            if (IsZoomed(Handle))
            {   // a maximised window hangs over the screen edge by its frame: pull the page back inside
                var r = (RECT)Marshal.PtrToStructure(m.LParam, typeof(RECT));
                int fx = GetSystemMetrics(32) + GetSystemMetrics(92), fy = GetSystemMetrics(33) + GetSystemMetrics(92);
                r.left += fx; r.right -= fx; r.top += fy; r.bottom -= fy;
                Marshal.StructureToPtr(r, m.LParam, false);
            }
            m.Result = IntPtr.Zero; // the whole window is page: no Windows title bar
            return;
        }
        base.WndProc(ref m);
    }

    void StartNc(int hit)
    {
        ReleaseCapture();
        SendMessage(Handle, WM_NCLBUTTONDOWN, (IntPtr)hit, IntPtr.Zero);
    }

    void SendState()
    {
        try { if (web.CoreWebView2 != null) web.CoreWebView2.PostWebMessageAsString(IsZoomed(Handle) ? "state:max" : "state:normal"); } catch (Exception) { }
    }

    readonly string url, data, boundsFile;
    readonly WebView2 web = new WebView2();
    FormWindowState preFullState; FormBorderStyle preFullBorder; bool full;

    public MainForm(string url, string data)
    {
        this.url = url; this.data = data;
        boundsFile = Path.Combine(data, "window.txt");
        Text = "Orrery";
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch (Exception) { }
        BackColor = Color.FromArgb(5, 6, 15);
        MinimumSize = new Size(820, 560);
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(1440, 900);
        RestoreBounds_();
        web.Dock = DockStyle.Fill;
        web.DefaultBackgroundColor = BackColor; // no white flash while loading
        Controls.Add(web);
        Load += async (s, e) => await Init();
        FormClosing += (s, e) => SaveBounds();
    }

    async System.Threading.Tasks.Task Init()
    {
        try
        {
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(data, "webview"));
            await web.EnsureCoreWebView2Async(env);
        }
        catch (Exception ex)
        {
            MessageBox.Show(this, "Orrery could not start its window:\n" + ex.Message, "Orrery", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Environment.Exit(3);
            return;
        }
        var cw = web.CoreWebView2;
        var st = cw.Settings;
        st.AreDevToolsEnabled = false;
        st.IsStatusBarEnabled = false;
        st.AreBrowserAcceleratorKeysEnabled = false; // let Orrery's own shortcuts (Ctrl+N, Ctrl+L, …) through
        st.IsGeneralAutofillEnabled = false;
        st.IsPasswordAutosaveEnabled = false;
        cw.DocumentTitleChanged += (s, e) => { Text = string.IsNullOrEmpty(cw.DocumentTitle) ? "Orrery" : cw.DocumentTitle; };
        // links to the outside world open in the normal browser; the window only ever shows Orrery
        cw.NewWindowRequested += (s, e) => { e.Handled = true; OpenExternal(e.Uri); };
        cw.NavigationStarting += (s, e) =>
        {
            // compare the parsed origin, not a string prefix (http://127.0.0.1:47823@evil.example would pass that)
            if (!SameOrigin(e.Uri, url)) { e.Cancel = true; OpenExternal(e.Uri); }
        };
        cw.ContainsFullScreenElementChanged += (s, e) => SetFull(cw.ContainsFullScreenElement);
        // the page's own title bar: window buttons, dragging and edge resizing
        cw.WebMessageReceived += (s, e) =>
        {
            string msg; try { msg = e.TryGetWebMessageAsString(); } catch (Exception) { return; }
            switch (msg)
            {
                case "min": ShowWindow(Handle, 6); break; // SW_MINIMIZE
                case "max": ShowWindow(Handle, IsZoomed(Handle) ? 9 : 3); break; // SW_RESTORE : SW_MAXIMIZE (native, so the restored size stays exact)
                case "close": Close(); break;
                case "drag": StartNc(HTCAPTION); break;
                case "resize:l": StartNc(10); break; case "resize:r": StartNc(11); break;
                case "resize:t": StartNc(12); break; case "resize:tl": StartNc(13); break; case "resize:tr": StartNc(14); break;
                case "resize:b": StartNc(15); break; case "resize:bl": StartNc(16); break; case "resize:br": StartNc(17); break;
                case "hello": SendState(); break;
            }
        };
        Resize += (s, e) => SendState();
        cw.Navigate(url);
    }

    static bool SameOrigin(string a, string b)
    {
        Uri x, y;
        if (!Uri.TryCreate(a, UriKind.Absolute, out x) || !Uri.TryCreate(b, UriKind.Absolute, out y)) return false;
        return x.Scheme == y.Scheme && string.Equals(x.Host, y.Host, StringComparison.OrdinalIgnoreCase) && x.Port == y.Port && string.IsNullOrEmpty(x.UserInfo);
    }

    static void OpenExternal(string uri)
    {
        if (uri != null && (uri.StartsWith("https://") || uri.StartsWith("http://")))
            try { Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true }); } catch (Exception) { }
    }

    void SetFull(bool on)
    {
        if (on == full) return;
        full = on;
        if (on)
        {
            preFullState = WindowState; preFullBorder = FormBorderStyle;
            FormBorderStyle = FormBorderStyle.None;
            if (WindowState == FormWindowState.Maximized) WindowState = FormWindowState.Normal;
            WindowState = FormWindowState.Maximized;
        }
        else
        {
            FormBorderStyle = preFullBorder;
            WindowState = preFullState;
        }
    }

    void RestoreBounds_()
    {
        try
        {
            var p = File.ReadAllText(boundsFile).Split(',');
            var r = new Rectangle(int.Parse(p[0]), int.Parse(p[1]), int.Parse(p[2]), int.Parse(p[3]));
            bool visible = false;
            foreach (var sc in Screen.AllScreens) if (sc.WorkingArea.IntersectsWith(r)) visible = true;
            if (!visible || r.Width < 400 || r.Height < 300) return;
            StartPosition = FormStartPosition.Manual;
            Bounds = r;
            if (p.Length > 4 && p[4] == "max") WindowState = FormWindowState.Maximized;
        }
        catch (Exception) { }
    }

    void SaveBounds()
    {
        try
        {
            if (full) SetFull(false);
            var r = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            Directory.CreateDirectory(data);
            File.WriteAllText(boundsFile, r.X + "," + r.Y + "," + r.Width + "," + r.Height + "," + (WindowState == FormWindowState.Maximized ? "max" : "normal"));
        }
        catch (Exception) { }
    }
}
