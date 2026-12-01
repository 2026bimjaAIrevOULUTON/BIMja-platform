using System;
using System.Diagnostics;
using System.Linq;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Autodesk.Revit.Attributes;
using Autodesk.Revit.DB;
using Autodesk.Revit.UI;
using Autodesk.Revit.UI.Events;

namespace BIMja.Bridge
{
    /// <summary>Loads with Revit: adds the BIMja tab (Connect, Open BIMja, Status, Disconnect) and the change tracker.</summary>
    public class App : IExternalApplication
    {
        internal static ChangeUpdater Updater;
        internal const string DefaultAppUrl = "https://2026bimjaairevouluton.github.io/BIMja-platform/";

        public Result OnStartup(UIControlledApplication app)
        {
            Bridge.Init(app);
            Updater = new ChangeUpdater(app.ActiveAddInId);
            try { Updater.Register(); } catch { /* another copy already registered it */ }

            const string tab = "BIMja";
            try { app.CreateRibbonTab(tab); } catch { /* tab exists */ }
            var panel = app.CreateRibbonPanel(tab, "Bridge");
            var asm = typeof(App).Assembly.Location;
            PushButtonData B(string name, string text, Type cmd, string tip, string glyph)
            {
                var d = new PushButtonData(name, text, asm, cmd.FullName) { ToolTip = tip, LargeImage = Icon(glyph, 32), Image = Icon(glyph, 16) };
                d.AvailabilityClassName = typeof(ProjectOpen).FullName;
                return d;
            }
            panel.AddItem(B("bimjaConnect", "Connect", typeof(ConnectCommand), "Start the bridge and show the pairing address to paste into BIMja (Coordinate → Revit).", "⇄"));
            panel.AddItem(B("bimjaOpen", "Open\nBIMja", typeof(OpenCommand), "Start the bridge and open BIMja in your browser, already paired.", "B"));
            panel.AddItem(B("bimjaStatus", "Status", typeof(StatusCommand), "Connection, operations applied and the last error.", "i"));
            panel.AddItem(B("bimjaDisconnect", "Disconnect", typeof(DisconnectCommand), "Stop the bridge. BIMja keeps its queue until you connect again.", "×"));

            app.ViewActivated += OnViewActivated;
            return Result.Succeeded;
        }

        public Result OnShutdown(UIControlledApplication app)
        {
            app.ViewActivated -= OnViewActivated;
            Bridge.Instance?.Stop();
            try { Updater?.Unregister(); } catch { }
            return Result.Succeeded;
        }

        static string _lastDoc;
        static void OnViewActivated(object sender, ViewActivatedEventArgs e)
        {
            var doc = e.Document; if (doc == null || doc.IsFamilyDocument) return;
            var b = Bridge.Instance; b.DocumentTitle = doc.Title;
            var key = doc.PathName + "|" + doc.Title;
            if (key != _lastDoc) { _lastDoc = key; Ids.Scan(doc); if (b.Connected) b.Send(new System.Text.Json.Nodes.JsonObject { ["type"] = "hello", ["protocol"] = Bridge.Protocol, ["revit"] = b.RevitVersion, ["document"] = doc.Title }); }
        }

        /// <summary>A plain BIMja-red square with a glyph, drawn at load time (no image files to ship).</summary>
        static ImageSource Icon(string glyph, int size)
        {
            var v = new DrawingVisual();
            using (var dc = v.RenderOpen())
            {
                dc.DrawRoundedRectangle(new SolidColorBrush(System.Windows.Media.Color.FromRgb(0xC8, 0x10, 0x2E)), null, new Rect(0, 0, size, size), size / 6.0, size / 6.0);
                var ft = new System.Windows.Media.FormattedText(glyph, System.Globalization.CultureInfo.InvariantCulture, FlowDirection.LeftToRight, new Typeface("Segoe UI Semibold"), size * 0.62, Brushes.White, 1.0);
                dc.DrawText(ft, new System.Windows.Point((size - ft.Width) / 2, (size - ft.Height) / 2));
            }
            var bmp = new RenderTargetBitmap(size, size, 96, 96, PixelFormats.Pbgra32); bmp.Render(v); bmp.Freeze();
            return bmp;
        }

        /// <summary>Start the bridge on the active project: scan BIMja ids and the catalogue, return the pairing address.</summary>
        internal static string StartFor(UIApplication ui)
        {
            var doc = ui.ActiveUIDocument?.Document ?? throw new InvalidOperationException("open a Revit project first");
            var b = Bridge.Instance; b.UiApp = ui; b.DocumentTitle = doc.Title;
            Ids.Scan(doc);
            try { b.Catalogue = Catalogue.Build(ui.Application, doc); } catch { b.Catalogue = null; }
            return b.Start();
        }
        internal static string AppUrl => Environment.GetEnvironmentVariable("BIMJA_APP") ?? DefaultAppUrl;
    }

    public class ProjectOpen : IExternalCommandAvailability
    {
        public bool IsCommandAvailable(UIApplication app, CategorySet selected) => app.ActiveUIDocument?.Document is Document d && !d.IsFamilyDocument;
    }

    [Transaction(TransactionMode.Manual)]
    public class ConnectCommand : IExternalCommand
    {
        public Result Execute(ExternalCommandData data, ref string message, ElementSet elements)
        {
            string address;
            try { address = App.StartFor(data.Application); } catch (Exception e) { message = e.Message; return Result.Failed; }
            var td = new TaskDialog("BIMja Bridge")
            {
                MainInstruction = "Paste this address into BIMja",
                MainContent = $"{address}\n\nIn BIMja: Coordinate → Revit → paste → Connect.\nOnly this PC can connect, and only with this address. It changes each time Revit starts.",
                CommonButtons = TaskDialogCommonButtons.Close,
            };
            td.AddCommandLink(TaskDialogCommandLinkId.CommandLink1, "Copy the address");
            td.AddCommandLink(TaskDialogCommandLinkId.CommandLink2, "Open BIMja in the browser, already paired");
            var r = td.Show();
            if (r == TaskDialogResult.CommandLink1) Clipboard.SetText(address);
            if (r == TaskDialogResult.CommandLink2) OpenCommand.Launch(address);
            return Result.Succeeded;
        }
    }

    [Transaction(TransactionMode.Manual)]
    public class OpenCommand : IExternalCommand
    {
        public Result Execute(ExternalCommandData data, ref string message, ElementSet elements)
        {
            try { Launch(App.StartFor(data.Application)); return Result.Succeeded; }
            catch (Exception e) { message = e.Message; return Result.Failed; }
        }
        internal static void Launch(string address) => Process.Start(new ProcessStartInfo(App.AppUrl + "#revit=" + address) { UseShellExecute = true });
    }

    [Transaction(TransactionMode.ReadOnly)]
    public class StatusCommand : IExternalCommand
    {
        public Result Execute(ExternalCommandData data, ref string message, ElementSet elements)
        {
            var b = Bridge.Instance; var doc = data.Application.ActiveUIDocument?.Document;
            var linked = doc == null ? 0 : Ids.All(doc).Count();
            TaskDialog.Show("BIMja Bridge",
                (b.Listening ? (b.Connected ? "Connected to BIMja." : "Waiting for BIMja to connect.") + $"\nAddress: {b.Server.Address}" : "Not started. Click Connect.") +
                $"\n\n{b.RevitVersion} · {b.DocumentTitle}\nElements linked to BIMja: {linked}\nOperations applied: {b.Applied} · failed: {b.Failed}" +
                (b.Paused ? "\nPaused from BIMja." : "") + (b.LastError != null ? $"\nLast error: {b.LastError}" : ""));
            return Result.Succeeded;
        }
    }

    [Transaction(TransactionMode.ReadOnly)]
    public class DisconnectCommand : IExternalCommand
    {
        public Result Execute(ExternalCommandData data, ref string message, ElementSet elements) { Bridge.Instance.Stop(); return Result.Succeeded; }
    }
}
