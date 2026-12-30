using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using System.Windows.Shell;

internal sealed class Setup : Window {
  static string Root = System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "HuoyingsheTournamentServer");
  static string AppFolder = System.IO.Path.Combine(Root, "app");
  static string Manager = System.IO.Path.Combine(AppFolder, "HysServer.exe");
  const string TitleText = "火影社赛事服务端";
  const string PackageMarker = "hys-server-windows-x64-v1";

  static readonly FontFamily UiFont = new FontFamily("MiSans, HarmonyOS Sans SC, Microsoft YaHei UI, Segoe UI");
  static readonly FontFamily MonoFont = new FontFamily("Cascadia Mono, Consolas, Courier New");

  static SolidColorBrush BrushOf(string hex) {
    var b = (SolidColorBrush)new BrushConverter().ConvertFromString(hex);
    b.Freeze();
    return b;
  }

  static readonly SolidColorBrush BgCanvas = BrushOf("#F4F6FA");
  static readonly SolidColorBrush BgCard = BrushOf("#FFFFFF");
  static readonly SolidColorBrush BgSoft = BrushOf("#F1F5FB");
  static readonly SolidColorBrush BorderSubtle = BrushOf("#E3EAF4");
  static readonly SolidColorBrush InkPrimary = BrushOf("#0F172A");
  static readonly SolidColorBrush InkSecondary = BrushOf("#475569");
  static readonly SolidColorBrush InkMuted = BrushOf("#64748B");
  static readonly SolidColorBrush BrandBlue = BrushOf("#2F7CF6");
  static readonly SolidColorBrush BrandBlueHover = BrushOf("#1E6CE8");
  static readonly SolidColorBrush BrandBlueSoft = BrushOf("#EAF2FF");
  static readonly SolidColorBrush DangerText = BrushOf("#DC2626");
  static readonly SolidColorBrush DangerSoft = BrushOf("#FEF2F2");
  static readonly SolidColorBrush DangerBorder = BrushOf("#FECACA");
  static readonly SolidColorBrush WarnBg = BrushOf("#FFFBEB");
  static readonly SolidColorBrush WarnBorder = BrushOf("#FDE68A");
  static readonly SolidColorBrush WarnInk = BrushOf("#92400E");
  static readonly SolidColorBrush SuccessSoft = BrushOf("#ECFDF5");
  static readonly SolidColorBrush SuccessInk = BrushOf("#059669");

  [DllImport("dwmapi.dll")]
  static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

  readonly CheckBox desktopLink;
  readonly Button primaryBtn;
  readonly Button removeBtn;
  readonly Button closeBtn;
  readonly TextBlock statusText;
  readonly TextBlock stepBadge;
  readonly ProgressBar progressBar;
  readonly Border alertBox;
  readonly TextBlock alertText;
  bool working;
  readonly bool isUpgrade;

  static bool Managed(string path) {
    string markerFile = System.IO.Path.Combine(path, "hys-package.txt");
    return File.Exists(markerFile) && File.ReadAllText(markerFile).Trim() == PackageMarker;
  }

  static BitmapImage LoadLogo() {
    try {
      var asm = Assembly.GetExecutingAssembly();
      using (Stream s = asm.GetManifestResourceStream("app-icon.png")) {
        if (s != null) {
          var bmp = new BitmapImage();
          bmp.BeginInit();
          bmp.CacheOption = BitmapCacheOption.OnLoad;
          bmp.StreamSource = s;
          bmp.EndInit();
          bmp.Freeze();
          return bmp;
        }
      }
    } catch { }
    return null;
  }

  static void Extract(string dest) {
    if (Directory.Exists(dest) || File.Exists(dest))
      throw new IOException("目标路径已存在，请指定一个新的空目录。");
    var asm = Assembly.GetExecutingAssembly();
    using (Stream zip = asm.GetManifestResourceStream("package.zip")) {
      if (zip == null) throw new InvalidDataException("安装包内缺少核心数据，请重新下载。");
      using (var digest = SHA256.Create()) {
        string hash = BitConverter.ToString(digest.ComputeHash(zip)).Replace("-", "").ToLowerInvariant();
        using (var reader = new StreamReader(asm.GetManifestResourceStream("package.sha256"))) {
          if (!String.Equals(hash, reader.ReadToEnd().Trim(), StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("安装包完整性校验未通过，文件可能已损坏，请重新下载。");
        }
      }
      zip.Position = 0;
      using (var archive = new ZipArchive(zip, ZipArchiveMode.Read)) {
        archive.ExtractToDirectory(dest);
      }
    }
    if (!Managed(dest) || !File.Exists(System.IO.Path.Combine(dest, "HysServer.exe")) || !File.Exists(System.IO.Path.Combine(dest, "runtime", "node.exe")))
      throw new InvalidDataException("解压结果不完整，请检查磁盘剩余空间后重试。");
  }

  static void Shortcut(string file) {
    Type type = Type.GetTypeFromProgID("WScript.Shell");
    dynamic shell = Activator.CreateInstance(type);
    dynamic item = shell.CreateShortcut(file);
    item.TargetPath = Manager;
    item.WorkingDirectory = AppFolder;
    item.Description = TitleText;
    item.IconLocation = Manager + ",0";
    item.Save();
  }

  static string LinkPath(Environment.SpecialFolder folder) {
    return System.IO.Path.Combine(Environment.GetFolderPath(folder), TitleText + ".lnk");
  }

  static void RemoveShortcut(string file) {
    if (!File.Exists(file)) return;
    dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
    dynamic item = shell.CreateShortcut(file);
    if (String.Equals((string)item.TargetPath, Manager, StringComparison.OrdinalIgnoreCase))
      File.Delete(file);
  }

  static void Deploy(bool uninstall) {
    DeployWithProgress(uninstall, null);
  }

  static void DeployWithProgress(bool uninstall, Action<string, int> report) {
    Directory.CreateDirectory(Root);
    if ((File.GetAttributes(Root) & FileAttributes.ReparsePoint) != 0)
      throw new IOException("安装目录为重定向路径，已停止操作以保护原文件。");
    using (var guard = new FileStream(System.IO.Path.Combine(Root, "running.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None)) {
      bool old = Directory.Exists(AppFolder);
      if (old && (!Managed(AppFolder) || (File.GetAttributes(AppFolder) & FileAttributes.ReparsePoint) != 0))
        throw new IOException("安装位置已有其他未知文件，已停止操作以保护原目录。");
      if (uninstall) {
        if (report != null) report("正在移除程序文件（赛事数据与备份完整保留）…", 60);
        if (old) Directory.Delete(AppFolder, true);
        if (report != null) report("程序已安全移除。", 100);
        return;
      }
      string temp = System.IO.Path.Combine(Root, "incoming-" + Guid.NewGuid().ToString("N"));
      string prior = System.IO.Path.Combine(Root, "previous-" + Guid.NewGuid().ToString("N"));
      try {
        if (report != null) report("1/3 正在校验安装包 SHA-256 并解压运行环境与 577 张 BP 素材…", 35);
        Extract(temp);
        if (report != null) report("2/3 正在切换到新版本程序目录…", 78);
        if (old) Directory.Move(AppFolder, prior);
        try {
          Directory.Move(temp, AppFolder);
        } catch {
          if (old && Directory.Exists(prior) && !Directory.Exists(AppFolder)) Directory.Move(prior, AppFolder);
          throw;
        }
        if (old && Managed(prior)) {
          try { Directory.Delete(prior, true); } catch { }
        }
        if (report != null) report("3/3 正在更新快捷方式并启动开服面板…", 95);
      } finally {
        if (Directory.Exists(temp)) {
          try { Directory.Delete(temp, true); } catch { }
        }
      }
    }
  }

  static ControlTemplate RoundedButtonTemplate(CornerRadius radius, SolidColorBrush normalBg, SolidColorBrush hoverBg, SolidColorBrush borderBrush, double borderThickness) {
    var tpl = new ControlTemplate(typeof(Button));
    var border = new FrameworkElementFactory(typeof(Border));
    border.Name = "bd";
    border.SetValue(Border.CornerRadiusProperty, radius);
    border.SetValue(Border.BackgroundProperty, normalBg);
    border.SetValue(Border.BorderBrushProperty, borderBrush ?? Brushes.Transparent);
    border.SetValue(Border.BorderThicknessProperty, new Thickness(borderThickness));
    border.SetValue(Border.PaddingProperty, new TemplateBindingExtension(Control.PaddingProperty));
    border.SetValue(Border.SnapsToDevicePixelsProperty, true);
    var cp = new FrameworkElementFactory(typeof(ContentPresenter));
    cp.SetValue(ContentPresenter.HorizontalAlignmentProperty, HorizontalAlignment.Center);
    cp.SetValue(ContentPresenter.VerticalAlignmentProperty, VerticalAlignment.Center);
    border.AppendChild(cp);
    tpl.VisualTree = border;

    var hover = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true };
    hover.Setters.Add(new Setter(Border.BackgroundProperty, hoverBg, "bd"));
    tpl.Triggers.Add(hover);

    var disabled = new Trigger { Property = UIElement.IsEnabledProperty, Value = false };
    disabled.Setters.Add(new Setter(UIElement.OpacityProperty, 0.5, "bd"));
    tpl.Triggers.Add(disabled);
    return tpl;
  }

  static Border MakeFeatureChip(string tag, string desc) {
    var card = new Border {
      Background = BgSoft,
      BorderBrush = BorderSubtle,
      BorderThickness = new Thickness(1),
      CornerRadius = new CornerRadius(12),
      Padding = new Thickness(12, 10, 12, 10)
    };
    var sp = new StackPanel();
    sp.Children.Add(new TextBlock {
      Text = tag,
      FontSize = 12.5,
      FontWeight = FontWeights.SemiBold,
      Foreground = InkPrimary
    });
    sp.Children.Add(new TextBlock {
      Text = desc,
      FontSize = 11,
      Foreground = InkMuted,
      Margin = new Thickness(0, 3, 0, 0),
      TextWrapping = TextWrapping.Wrap
    });
    card.Child = sp;
    return card;
  }

  static Grid MakePathRow(string label, string value, string hint) {
    var g = new Grid { Margin = new Thickness(0, 4, 0, 4) };
    g.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(74) });
    g.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    var lbl = new TextBlock {
      Text = label,
      FontSize = 12,
      Foreground = InkMuted,
      VerticalAlignment = VerticalAlignment.Center
    };
    var right = new StackPanel();
    right.Children.Add(new TextBlock {
      Text = value,
      FontFamily = MonoFont,
      FontSize = 11.5,
      Foreground = InkPrimary,
      TextTrimming = TextTrimming.CharacterEllipsis,
      ToolTip = value
    });
    if (!string.IsNullOrEmpty(hint)) {
      right.Children.Add(new TextBlock {
        Text = hint,
        FontSize = 11,
        Foreground = InkMuted,
        Margin = new Thickness(0, 2, 0, 0)
      });
    }
    Grid.SetColumn(right, 1);
    g.Children.Add(lbl);
    g.Children.Add(right);
    return g;
  }

  public Setup() {
    isUpgrade = File.Exists(Manager);
    Title = TitleText + " · 一键安装";
    FontFamily = UiFont;
    Width = 616;
    Height = 508;
    ResizeMode = ResizeMode.NoResize;
    WindowStartupLocation = WindowStartupLocation.CenterScreen;
    Background = BgCanvas;
    SnapsToDevicePixels = true;
    UseLayoutRounding = true;
    TextOptions.SetTextFormattingMode(this, TextFormattingMode.Display);

    var chrome = new WindowChrome {
      CaptionHeight = 46,
      CornerRadius = new CornerRadius(14),
      GlassFrameThickness = new Thickness(0),
      ResizeBorderThickness = new Thickness(0),
      UseAeroCaptionButtons = false
    };
    WindowChrome.SetWindowChrome(this, chrome);
    WindowStyle = WindowStyle.None;

    var logoImg = LoadLogo();
    if (logoImg != null) Icon = logoImg;

    var outer = new Border {
      Background = BgCanvas,
      BorderBrush = BrushOf("#D7E1EE"),
      BorderThickness = new Thickness(1)
    };
    var rootGrid = new Grid();
    rootGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(46) });
    rootGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
    rootGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

    // Custom modern title bar
    var topBar = new Grid { Background = BgCanvas, Margin = new Thickness(20, 0, 12, 0) };
    topBar.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    topBar.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

    var barLeft = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
    barLeft.Children.Add(new TextBlock {
      Text = TitleText + "  ·  安装向导",
      FontSize = 12.5,
      FontWeight = FontWeights.SemiBold,
      Foreground = InkSecondary,
      VerticalAlignment = VerticalAlignment.Center
    });
    topBar.Children.Add(barLeft);

    var winBtns = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
    var minBtn = new Button {
      Content = "─",
      Width = 34, Height = 30,
      Foreground = InkSecondary,
      FontSize = 11,
      Cursor = Cursors.Hand,
      Template = RoundedButtonTemplate(new CornerRadius(8), Brushes.Transparent, BrushOf("#E6EDF7"), null, 0)
    };
    WindowChrome.SetIsHitTestVisibleInChrome(minBtn, true);
    minBtn.Click += delegate { WindowState = WindowState.Minimized; };

    closeBtn = new Button {
      Content = "✕",
      Width = 34, Height = 30,
      Margin = new Thickness(4, 0, 0, 0),
      Foreground = InkSecondary,
      FontSize = 11.5,
      Cursor = Cursors.Hand,
      Template = RoundedButtonTemplate(new CornerRadius(8), Brushes.Transparent, BrushOf("#FEE2E2"), null, 0)
    };
    WindowChrome.SetIsHitTestVisibleInChrome(closeBtn, true);
    closeBtn.Click += delegate { if (!working) Close(); };
    winBtns.Children.Add(minBtn);
    winBtns.Children.Add(closeBtn);
    Grid.SetColumn(winBtns, 1);
    topBar.Children.Add(winBtns);
    rootGrid.Children.Add(topBar);

    // Main content
    var body = new StackPanel { Margin = new Thickness(24, 2, 24, 16) };
    Grid.SetRow(body, 1);

    // Hero Card
    var heroCard = new Border {
      Background = BgCard,
      BorderBrush = BorderSubtle,
      BorderThickness = new Thickness(1),
      CornerRadius = new CornerRadius(16),
      Padding = new Thickness(20, 18, 20, 18),
      Effect = new DropShadowEffect { BlurRadius = 18, ShadowDepth = 2, Opacity = 0.05, Color = Colors.Black }
    };
    var heroStack = new StackPanel();

    var heroTop = new Grid();
    heroTop.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
    heroTop.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

    var logoBox = new Border {
      Width = 54, Height = 54,
      CornerRadius = new CornerRadius(14),
      Background = BrushOf("#0F172A"),
      ClipToBounds = true,
      Margin = new Thickness(0, 0, 16, 0),
      VerticalAlignment = VerticalAlignment.Center
    };
    if (logoImg != null) {
      var img = new Image { Source = logoImg, Stretch = Stretch.UniformToFill };
      RenderOptions.SetBitmapScalingMode(img, BitmapScalingMode.HighQuality);
      logoBox.Child = img;
    } else {
      logoBox.Child = new TextBlock {
        Text = "火", FontSize = 24, FontWeight = FontWeights.Bold, Foreground = BrushOf("#F5B856"),
        HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center
      };
    }
    heroTop.Children.Add(logoBox);

    var titleCol = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
    var titleLine = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
    titleLine.Children.Add(new TextBlock {
      Text = TitleText,
      FontSize = 20,
      FontWeight = FontWeights.Bold,
      Foreground = InkPrimary,
      VerticalAlignment = VerticalAlignment.Center
    });
    var modePill = new Border {
      Background = isUpgrade ? SuccessSoft : BrandBlueSoft,
      CornerRadius = new CornerRadius(11),
      Padding = new Thickness(10, 3, 10, 3),
      Margin = new Thickness(10, 0, 0, 0),
      VerticalAlignment = VerticalAlignment.Center,
      Child = new TextBlock {
        Text = isUpgrade ? "检测到已安装 · 覆盖升级" : "Windows x64 · 离线一键版",
        FontSize = 11,
        FontWeight = FontWeights.SemiBold,
        Foreground = isUpgrade ? SuccessInk : BrandBlue
      }
    };
    titleLine.Children.Add(modePill);
    titleCol.Children.Add(titleLine);

    titleCol.Children.Add(new TextBlock {
      Text = isUpgrade
        ? "升级程序会自动保留现有账号、赛事数据与全部备份"
        : "在这台电脑一键开服，选手用手机浏览器扫码即可参赛",
      FontSize = 13,
      Foreground = InkSecondary,
      Margin = new Thickness(0, 6, 0, 0)
    });
    Grid.SetColumn(titleCol, 1);
    heroTop.Children.Add(titleCol);
    heroStack.Children.Add(heroTop);

    // 3 Highlights
    var chips = new Grid { Margin = new Thickness(0, 16, 0, 0) };
    chips.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    chips.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(10) });
    chips.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    chips.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(10) });
    chips.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

    var c1 = MakeFeatureChip("零依赖全离线", "内置 Node 24 与 577 张 BP 图");
    var c2 = MakeFeatureChip("免管理员权限", "安装至当前用户，不改动防火墙");
    var c3 = MakeFeatureChip("数据独立存放", "更新或移除程序均不丢赛事记录");
    Grid.SetColumn(c1, 0);
    Grid.SetColumn(c2, 2);
    Grid.SetColumn(c3, 4);
    chips.Children.Add(c1);
    chips.Children.Add(c2);
    chips.Children.Add(c3);
    heroStack.Children.Add(chips);

    heroCard.Child = heroStack;
    body.Children.Add(heroCard);

    // Options & paths card
    var infoCard = new Border {
      Background = BgCard,
      BorderBrush = BorderSubtle,
      BorderThickness = new Thickness(1),
      CornerRadius = new CornerRadius(14),
      Padding = new Thickness(18, 13, 18, 13),
      Margin = new Thickness(0, 12, 0, 0)
    };
    var infoStack = new StackPanel();
    infoStack.Children.Add(MakePathRow("程序位置", AppFolder, null));
    infoStack.Children.Add(MakePathRow("赛事数据", System.IO.Path.Combine(Root, "data"), "账号、赛程数据库（ninja.sqlite）与备份均保存于此"));

    var sep = new Border { Height = 1, Background = BgSoft, Margin = new Thickness(0, 8, 0, 8) };
    infoStack.Children.Add(sep);

    desktopLink = new CheckBox {
      Content = "创建桌面与开始菜单快捷方式（下次可直接双击启动）",
      IsChecked = true,
      FontSize = 12.5,
      Foreground = InkPrimary,
      VerticalContentAlignment = VerticalAlignment.Center,
      Cursor = Cursors.Hand
    };
    infoStack.Children.Add(desktopLink);
    infoCard.Child = infoStack;
    body.Children.Add(infoCard);

    // Progress & alert area
    var progressWrap = new StackPanel { Margin = new Thickness(2, 12, 2, 0) };
    var statusRow = new Grid();
    statusRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    statusRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

    statusText = new TextBlock {
      Text = isUpgrade ? "确认已关闭旧版开服窗口后，点击下方按钮更新。" : "准备就绪，全程约需 3–5 秒，安装后会自动弹出开服面板。",
      FontSize = 12,
      Foreground = InkSecondary,
      TextTrimming = TextTrimming.CharacterEllipsis
    };
    stepBadge = new TextBlock {
      Text = "",
      FontSize = 11.5,
      FontWeight = FontWeights.SemiBold,
      Foreground = BrandBlue
    };
    Grid.SetColumn(stepBadge, 1);
    statusRow.Children.Add(statusText);
    statusRow.Children.Add(stepBadge);
    progressWrap.Children.Add(statusRow);

    progressBar = new ProgressBar {
      Height = 7,
      Minimum = 0,
      Maximum = 100,
      Value = 0,
      Margin = new Thickness(0, 7, 0, 0),
      Foreground = BrandBlue,
      Background = BrandBlueSoft,
      BorderThickness = new Thickness(0),
      Visibility = Visibility.Collapsed
    };
    progressWrap.Children.Add(progressBar);

    alertBox = new Border {
      Background = WarnBg,
      BorderBrush = WarnBorder,
      BorderThickness = new Thickness(1),
      CornerRadius = new CornerRadius(10),
      Padding = new Thickness(12, 8, 12, 8),
      Margin = new Thickness(0, 8, 0, 0),
      Visibility = Visibility.Collapsed
    };
    alertText = new TextBlock {
      FontSize = 12,
      Foreground = WarnInk,
      TextWrapping = TextWrapping.Wrap
    };
    alertBox.Child = alertText;
    progressWrap.Children.Add(alertBox);

    body.Children.Add(progressWrap);
    rootGrid.Children.Add(body);

    // Bottom Dock
    var footer = new Border {
      Background = BgCard,
      BorderBrush = BorderSubtle,
      BorderThickness = new Thickness(0, 1, 0, 0),
      Padding = new Thickness(24, 13, 24, 13)
    };
    Grid.SetRow(footer, 2);
    var footGrid = new Grid();
    footGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
    footGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    footGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

    removeBtn = new Button {
      Content = "移除程序（保留数据）",
      Height = 40,
      Padding = new Thickness(16, 0, 16, 0),
      Foreground = DangerText,
      FontSize = 12.5,
      FontWeight = FontWeights.SemiBold,
      Cursor = Cursors.Hand,
      Visibility = isUpgrade ? Visibility.Visible : Visibility.Collapsed,
      Template = RoundedButtonTemplate(new CornerRadius(11), DangerSoft, BrushOf("#FEE2E2"), DangerBorder, 1)
    };
    removeBtn.Click += delegate {
      var r = MessageBox.Show(this,
        "仅移除服务端程序和快捷方式，您的赛事数据库、账号与备份都会完整保留在数据目录中。\n\n确定要移除程序吗？",
        TitleText, MessageBoxButton.OKCancel, MessageBoxImage.Question);
      if (r == MessageBoxResult.OK) RunAction(true);
    };
    footGrid.Children.Add(removeBtn);

    primaryBtn = new Button {
      Content = isUpgrade ? "立即更新并启动" : "一键安装并启动",
      MinWidth = 172,
      Height = 42,
      Padding = new Thickness(24, 0, 24, 0),
      Foreground = Brushes.White,
      FontSize = 13.5,
      FontWeight = FontWeights.Bold,
      Cursor = Cursors.Hand,
      Template = RoundedButtonTemplate(new CornerRadius(12), BrandBlue, BrandBlueHover, null, 0)
    };
    primaryBtn.Click += delegate { RunAction(false); };
    Grid.SetColumn(primaryBtn, 2);
    footGrid.Children.Add(primaryBtn);

    footer.Child = footGrid;
    rootGrid.Children.Add(footer);

    outer.Child = rootGrid;
    Content = outer;

    SourceInitialized += delegate {
      try {
        int pref = 2; // DWMWCP_ROUND on Windows 11
        DwmSetWindowAttribute(new WindowInteropHelper(this).Handle, 33, ref pref, sizeof(int));
      } catch { }
    };
    Closing += (s, e) => { if (working) e.Cancel = true; };
  }

  async void RunAction(bool uninstall) {
    working = true;
    primaryBtn.IsEnabled = false;
    removeBtn.IsEnabled = false;
    desktopLink.IsEnabled = false;
    closeBtn.IsEnabled = false;
    alertBox.Visibility = Visibility.Collapsed;
    progressBar.Visibility = Visibility.Visible;
    progressBar.IsIndeterminate = false;
    progressBar.Value = 12;
    statusText.Text = uninstall ? "正在移除程序…" : "正在准备安装…";
    stepBadge.Text = "12%";

    try {
      await Task.Run(() => DeployWithProgress(uninstall, (msg, pct) => {
        Dispatcher.BeginInvoke(new Action(() => {
          statusText.Text = msg;
          progressBar.Value = pct;
          stepBadge.Text = pct + "%";
        }));
      }));

      try {
        string desktop = LinkPath(Environment.SpecialFolder.DesktopDirectory);
        string programs = LinkPath(Environment.SpecialFolder.Programs);
        if (uninstall) {
          RemoveShortcut(desktop);
          RemoveShortcut(programs);
        } else {
          Shortcut(programs);
          if (desktopLink.IsChecked == true) Shortcut(desktop);
        }
      } catch {
        MessageBox.Show(this, "程序已安装完成，但创建快捷方式失败。\n你可以直接运行：\n" + Manager, TitleText, MessageBoxButton.OK, MessageBoxImage.Information);
      }

      progressBar.Value = 100;
      stepBadge.Text = "100%";
      if (uninstall) {
        statusText.Text = "程序已移除，您的赛事与备份数据仍完整保留。";
        MessageBox.Show(this, "服务端程序已安全移除。\n\n赛事数据库和备份仍保存在：\n" + System.IO.Path.Combine(Root, "data"), TitleText, MessageBoxButton.OK, MessageBoxImage.Information);
      } else {
        Process.Start(new ProcessStartInfo(Manager) { WorkingDirectory = AppFolder, UseShellExecute = false });
      }
      working = false;
      Close();
    } catch (IOException ex) {
      working = false;
      primaryBtn.IsEnabled = true;
      removeBtn.IsEnabled = true;
      desktopLink.IsEnabled = true;
      closeBtn.IsEnabled = true;
      progressBar.Visibility = Visibility.Collapsed;
      stepBadge.Text = "";
      bool locked = ex.Message.Contains("running.lock") || ex.Message.Contains("进程") || ex.Message.Contains("process");
      statusText.Text = locked ? "请先停止并关闭正在运行的开服窗口，然后重试。" : "操作未能完成，请查看下方提示。";
      alertText.Text = locked
        ? "检测到「火影社赛事服务端」开服窗口正在运行（或在右下角系统托盘中）。请先右键托盘图标或打开原窗口停止并退出，再点击「" + primaryBtn.Content + "」重试。"
        : ex.Message;
      alertBox.Visibility = Visibility.Visible;
    } catch (Exception ex) {
      working = false;
      primaryBtn.IsEnabled = true;
      removeBtn.IsEnabled = true;
      desktopLink.IsEnabled = true;
      closeBtn.IsEnabled = true;
      progressBar.Visibility = Visibility.Collapsed;
      stepBadge.Text = "";
      statusText.Text = "操作未能完成，请查看下方原因。";
      alertText.Text = ex.Message;
      alertBox.Visibility = Visibility.Visible;
    }
  }

  [STAThread]
  public static int Main(string[] args) {
    if (args.Length == 2 && args[0] == "--extract") {
      try {
        Extract(System.IO.Path.GetFullPath(args[1]));
        return 0;
      } catch (Exception e) {
        Console.Error.WriteLine(e.Message);
        return 1;
      }
    }
    var app = new Application { ShutdownMode = ShutdownMode.OnMainWindowClose };
    app.Run(new Setup());
    return 0;
  }
}
