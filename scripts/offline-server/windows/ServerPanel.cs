using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using System.Windows.Shell;
using System.Windows.Threading;
using Microsoft.Win32;

internal sealed class ServerPanel : Window {
  sealed class NetOption {
    public string Ip;
    public string AdapterName;
    public string Display;
    public bool IsLocal;
    public bool IsVirtual;
    public bool HasGateway;
    public override string ToString() { return Display; }
  }

  static readonly string AppDir = AppDomain.CurrentDomain.BaseDirectory;
  static readonly string Root = System.IO.Path.GetFullPath(System.IO.Path.Combine(AppDir, ".."));
  static readonly string Data = System.IO.Path.Combine(Root, "data");
  static readonly string Config = System.IO.Path.Combine(Data, "panel.txt");
  static readonly string RegFile = System.IO.Path.Combine(Data, "registration.txt");
  static readonly string DbFile = System.IO.Path.Combine(Data, "ninja.sqlite");
  static readonly string BackupsDir = System.IO.Path.Combine(Data, "backups");
  static readonly string LogFile = System.IO.Path.Combine(Data, "server.log");
  const string TitleText = "火影社赛事服务端";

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
  static readonly SolidColorBrush BgCode = BrushOf("#F8FAFD");
  static readonly SolidColorBrush BorderSubtle = BrushOf("#E3EAF4");
  static readonly SolidColorBrush BorderStrong = BrushOf("#CBD7E8");
  static readonly SolidColorBrush InkPrimary = BrushOf("#0F172A");
  static readonly SolidColorBrush InkSecondary = BrushOf("#475569");
  static readonly SolidColorBrush InkMuted = BrushOf("#64748B");
  static readonly SolidColorBrush BrandBlue = BrushOf("#2F7CF6");
  static readonly SolidColorBrush BrandBlueHover = BrushOf("#1E6CE8");
  static readonly SolidColorBrush BrandBlueSoft = BrushOf("#EAF2FF");
  static readonly SolidColorBrush BrandBlueSoftHover = BrushOf("#D8E8FF");
  static readonly SolidColorBrush SuccessInk = BrushOf("#059669");
  static readonly SolidColorBrush SuccessDot = BrushOf("#10B981");
  static readonly SolidColorBrush SuccessSoft = BrushOf("#ECFDF5");
  static readonly SolidColorBrush SuccessBorder = BrushOf("#A7F3D0");
  static readonly SolidColorBrush DangerInk = BrushOf("#DC2626");
  static readonly SolidColorBrush DangerSoft = BrushOf("#FEF2F2");
  static readonly SolidColorBrush DangerHover = BrushOf("#FEE2E2");
  static readonly SolidColorBrush DangerBorder = BrushOf("#FECACA");
  static readonly SolidColorBrush WarnInk = BrushOf("#B45309");
  static readonly SolidColorBrush WarnSoft = BrushOf("#FFFBEB");
  static readonly SolidColorBrush WarnBorder = BrushOf("#FDE68A");
  static readonly SolidColorBrush DarkTerminal = BrushOf("#0F172A");
  static readonly SolidColorBrush DarkTerminalInk = BrushOf("#E2E8F0");

  [DllImport("dwmapi.dll")]
  static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

  readonly List<NetOption> netOptions = new List<NetOption>();
  readonly List<string> logLines = new List<string>();
  readonly object logSync = new object();
  readonly BitmapImage logoImage;
  readonly DispatcherTimer uptimeTimer;
  readonly DispatcherTimer toastTimer;

  // Header & Nav
  readonly Border statusPill;
  readonly Ellipse statusDot;
  readonly TextBlock statusLabel;
  readonly TextBlock headerMeta;
  readonly Button[] navButtons = new Button[4];
  readonly FrameworkElement[] tabViews = new FrameworkElement[4];
  int currentTab;

  // Stepper
  readonly Border[] stepBadges = new Border[4];
  readonly TextBlock[] stepLabels = new TextBlock[4];

  // Tab 1: Overview
  readonly TextBlock urlText;
  readonly TextBlock localUrlSubText;
  readonly Button copyUrlBtn;
  readonly Button openUrlBtn;
  readonly TextBlock codeText;
  readonly Button copyCodeBtn;
  readonly Button editCodeBtn;
  readonly Button copyNoticeBtn;
  readonly ComboBox networkBox;
  readonly Button refreshNetBtn;
  readonly TextBox portBox;
  readonly CheckBox requireCodeToggle;
  readonly CheckBox autoOpenToggle;
  readonly CheckBox trayToggle;
  readonly TextBlock settingsHint;
  readonly Image qrImage;
  readonly Border qrFrame;
  readonly StackPanel qrEmptyPanel;
  readonly TextBlock qrEmptyTitle;
  readonly TextBlock qrEmptySub;
  readonly TextBlock qrCaption;
  readonly Button zoomQrBtn;
  readonly Button saveQrBtn;

  // Tab 2: Backups & Data
  readonly TextBlock dbStatUsers;
  readonly TextBlock dbStatEvents;
  readonly TextBlock dbStatSize;
  readonly TextBlock dbStatBackups;
  readonly Button tabBackupBtn;
  readonly StackPanel backupListPanel;

  // Tab 3: Guide & Diagnostics
  readonly Button diagRunBtn;
  readonly StackPanel diagResultPanel;
  readonly Button copyFwCmdBtn;

  // Tab 4: Logs
  readonly TextBox logViewer;

  // Footer dock
  readonly Button primaryActionBtn;
  readonly Button restartBtn;
  readonly Button dockOpenBtn;
  readonly Button dockBackupBtn;
  readonly Border toastPill;
  readonly TextBlock toastText;

  // Runtime state
  Process child;
  string endpoint;
  string localUrl;
  string currentCode;
  int currentPort = 8787;
  int statsUsers = -1;
  int statsEvents = -1;
  byte[] qrPngBytes;
  DateTime startedAt;
  bool stopping;
  bool restarting;
  bool forceExit;
  bool trayTipShown;
  System.Windows.Forms.NotifyIcon trayIcon;

  static BitmapImage LoadEmbeddedLogo() {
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

  static ControlTemplate MakeButtonTemplate(CornerRadius radius, SolidColorBrush normalBg, SolidColorBrush hoverBg, SolidColorBrush borderBrush, double borderThickness) {
    var tpl = new ControlTemplate(typeof(Button));
    var bd = new FrameworkElementFactory(typeof(Border));
    bd.Name = "bd";
    bd.SetValue(Border.CornerRadiusProperty, radius);
    bd.SetValue(Border.BackgroundProperty, normalBg);
    bd.SetValue(Border.BorderBrushProperty, borderBrush ?? Brushes.Transparent);
    bd.SetValue(Border.BorderThicknessProperty, new Thickness(borderThickness));
    bd.SetValue(Border.PaddingProperty, new TemplateBindingExtension(Control.PaddingProperty));
    bd.SetValue(Border.SnapsToDevicePixelsProperty, true);
    var cp = new FrameworkElementFactory(typeof(ContentPresenter));
    cp.SetValue(ContentPresenter.HorizontalAlignmentProperty, HorizontalAlignment.Center);
    cp.SetValue(ContentPresenter.VerticalAlignmentProperty, VerticalAlignment.Center);
    bd.AppendChild(cp);
    tpl.VisualTree = bd;

    var hover = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true };
    hover.Setters.Add(new Setter(Border.BackgroundProperty, hoverBg, "bd"));
    tpl.Triggers.Add(hover);

    var disabled = new Trigger { Property = UIElement.IsEnabledProperty, Value = false };
    disabled.Setters.Add(new Setter(UIElement.OpacityProperty, 0.45, "bd"));
    tpl.Triggers.Add(disabled);
    return tpl;
  }

  static ControlTemplate MakeSwitchTemplate() {
    var tpl = new ControlTemplate(typeof(CheckBox));
    var root = new FrameworkElementFactory(typeof(DockPanel));
    root.SetValue(DockPanel.LastChildFillProperty, true);

    var track = new FrameworkElementFactory(typeof(Border));
    track.Name = "track";
    track.SetValue(DockPanel.DockProperty, Dock.Right);
    track.SetValue(Border.WidthProperty, 42.0);
    track.SetValue(Border.HeightProperty, 24.0);
    track.SetValue(Border.CornerRadiusProperty, new CornerRadius(12));
    track.SetValue(Border.BackgroundProperty, BrushOf("#CBD5E1"));
    track.SetValue(Border.VerticalAlignmentProperty, VerticalAlignment.Center);
    track.SetValue(Border.PaddingProperty, new Thickness(2));

    var knob = new FrameworkElementFactory(typeof(Border));
    knob.Name = "knob";
    knob.SetValue(Border.WidthProperty, 20.0);
    knob.SetValue(Border.HeightProperty, 20.0);
    knob.SetValue(Border.CornerRadiusProperty, new CornerRadius(10));
    knob.SetValue(Border.BackgroundProperty, Brushes.White);
    knob.SetValue(Border.HorizontalAlignmentProperty, HorizontalAlignment.Left);
    track.AppendChild(knob);

    var cp = new FrameworkElementFactory(typeof(ContentPresenter));
    cp.SetValue(ContentPresenter.VerticalAlignmentProperty, VerticalAlignment.Center);
    cp.SetValue(ContentPresenter.MarginProperty, new Thickness(0, 0, 12, 0));

    root.AppendChild(track);
    root.AppendChild(cp);
    tpl.VisualTree = root;

    var chk = new Trigger { Property = ToggleButton.IsCheckedProperty, Value = true };
    chk.Setters.Add(new Setter(Border.BackgroundProperty, BrandBlue, "track"));
    chk.Setters.Add(new Setter(Border.HorizontalAlignmentProperty, HorizontalAlignment.Right, "knob"));
    tpl.Triggers.Add(chk);

    var dis = new Trigger { Property = UIElement.IsEnabledProperty, Value = false };
    dis.Setters.Add(new Setter(UIElement.OpacityProperty, 0.55, "track"));
    tpl.Triggers.Add(dis);
    return tpl;
  }

  static Border MakeCard(UIElement child, Thickness padding, Thickness margin) {
    return new Border {
      Background = BgCard,
      BorderBrush = BorderSubtle,
      BorderThickness = new Thickness(1),
      CornerRadius = new CornerRadius(16),
      Padding = padding,
      Margin = margin,
      Effect = new DropShadowEffect { BlurRadius = 16, ShadowDepth = 2, Opacity = 0.045, Color = Colors.Black },
      Child = child
    };
  }

  static Button MakePillButton(string text, SolidColorBrush bg, SolidColorBrush hoverBg, SolidColorBrush fg, SolidColorBrush border, double height, Thickness padding, double fontSize, FontWeight weight) {
    return new Button {
      Content = text,
      Height = height,
      Padding = padding,
      Foreground = fg,
      FontSize = fontSize,
      FontWeight = weight,
      Cursor = Cursors.Hand,
      Template = MakeButtonTemplate(new CornerRadius(height >= 40 ? 11 : 9), bg, hoverBg, border, border == null ? 0 : 1)
    };
  }

  static string FormatSize(long bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024.0).ToString("0.0") + " KB";
    return (bytes / (1024.0 * 1024.0)).ToString("0.00") + " MB";
  }

  static bool LooksVirtualAdapter(NetworkInterface nic) {
    string s = ((nic.Name ?? "") + " " + (nic.Description ?? "")).ToLowerInvariant();
    string[] markers = new string[] {
      "virtual", "vmware", "vbox", "virtualbox", "hyper-v", "vethernet", "wsl",
      "docker", "tap-", "tun", "zerotier", "tailscale", "hamachi", "radmin", "npcap", "bluetooth", "teredo"
    };
    for (int i = 0; i < markers.Length; i++) {
      if (s.Contains(markers[i])) return true;
    }
    return false;
  }

  static string FriendlyAdapterTag(NetworkInterface nic, bool isVirtual) {
    if (isVirtual) return "虚拟网卡";
    if (nic.NetworkInterfaceType == NetworkInterfaceType.Wireless80211) return "Wi-Fi";
    if (nic.NetworkInterfaceType == NetworkInterfaceType.Ethernet || nic.NetworkInterfaceType == NetworkInterfaceType.GigabitEthernet) return "有线网";
    return "局域网";
  }

  static string GenerateRandomCode() {
    byte[] raw = new byte[5];
    using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(raw);
    return BitConverter.ToString(raw).Replace("-", "").ToUpperInvariant();
  }

  static string ReadOrCreateCode() {
    Directory.CreateDirectory(Data);
    if (!File.Exists(RegFile)) {
      File.WriteAllText(RegFile, GenerateRandomCode(), new UTF8Encoding(false));
    }
    return File.ReadAllText(RegFile, Encoding.UTF8).Trim();
  }

  public ServerPanel() {
    logoImage = LoadEmbeddedLogo();
    Title = TitleText;
    FontFamily = UiFont;
    Width = 912;
    Height = 678;
    ResizeMode = ResizeMode.CanMinimize;
    WindowStartupLocation = WindowStartupLocation.CenterScreen;
    Background = BgCanvas;
    SnapsToDevicePixels = true;
    UseLayoutRounding = true;
    TextOptions.SetTextFormattingMode(this, TextFormattingMode.Display);

    var chrome = new WindowChrome {
      CaptionHeight = 56,
      CornerRadius = new CornerRadius(14),
      GlassFrameThickness = new Thickness(0),
      ResizeBorderThickness = new Thickness(0),
      UseAeroCaptionButtons = false
    };
    WindowChrome.SetWindowChrome(this, chrome);
    WindowStyle = WindowStyle.None;
    if (logoImage != null) Icon = logoImage;

    uptimeTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(1) };
    uptimeTimer.Tick += delegate { UpdateHeaderMeta(); };
    toastTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(4.2) };
    toastTimer.Tick += delegate {
      toastTimer.Stop();
      toastPill.Visibility = Visibility.Collapsed;
    };

    var outer = new Border {
      Background = BgCanvas,
      BorderBrush = BrushOf("#D7E1EE"),
      BorderThickness = new Thickness(1)
    };
    var mainGrid = new Grid();
    mainGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(58) });   // Header
    mainGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });     // Segmented Nav
    mainGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) }); // Tab content
    mainGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(66) });   // Bottom Dock

    // ==================== HEADER ====================
    var header = new Grid { Background = BgCard };
    header.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    header.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
    var headerBorder = new Border {
      Background = BgCard,
      BorderBrush = BorderSubtle,
      BorderThickness = new Thickness(0, 0, 0, 1),
      Padding = new Thickness(20, 0, 12, 0),
      Child = header
    };

    var brandLeft = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
    var logoFrame = new Border {
      Width = 36, Height = 36,
      CornerRadius = new CornerRadius(10),
      Background = BrushOf("#0F172A"),
      ClipToBounds = true,
      Margin = new Thickness(0, 0, 12, 0)
    };
    if (logoImage != null) {
      var img = new Image { Source = logoImage, Stretch = Stretch.UniformToFill };
      RenderOptions.SetBitmapScalingMode(img, BitmapScalingMode.HighQuality);
      logoFrame.Child = img;
    } else {
      logoFrame.Child = new TextBlock {
        Text = "火", FontSize = 18, FontWeight = FontWeights.Bold, Foreground = BrushOf("#F5B856"),
        HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center
      };
    }
    brandLeft.Children.Add(logoFrame);

    var brandText = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
    brandText.Children.Add(new TextBlock {
      Text = TitleText,
      FontSize = 15,
      FontWeight = FontWeights.Bold,
      Foreground = InkPrimary
    });
    headerMeta = new TextBlock {
      Text = "离线一键版  ·  正在准备启动",
      FontSize = 11.5,
      Foreground = InkMuted,
      Margin = new Thickness(0, 1, 0, 0)
    };
    brandText.Children.Add(headerMeta);
    brandLeft.Children.Add(brandText);
    header.Children.Add(brandLeft);

    var headerRight = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
    statusDot = new Ellipse { Width = 8, Height = 8, Fill = InkMuted, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 7, 0) };
    statusLabel = new TextBlock { Text = "已停止", FontSize = 12, FontWeight = FontWeights.SemiBold, Foreground = InkSecondary, VerticalAlignment = VerticalAlignment.Center };
    var pillInner = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
    pillInner.Children.Add(statusDot);
    pillInner.Children.Add(statusLabel);
    statusPill = new Border {
      Background = BgSoft,
      BorderBrush = BorderSubtle,
      BorderThickness = new Thickness(1),
      CornerRadius = new CornerRadius(14),
      Padding = new Thickness(12, 5, 13, 5),
      Margin = new Thickness(0, 0, 12, 0),
      Child = pillInner
    };
    headerRight.Children.Add(statusPill);

    var minBtn = new Button {
      Content = "─",
      Width = 34, Height = 30,
      Foreground = InkSecondary, FontSize = 11, Cursor = Cursors.Hand,
      ToolTip = "最小化窗口",
      Template = MakeButtonTemplate(new CornerRadius(8), Brushes.Transparent, BgSoft, null, 0)
    };
    WindowChrome.SetIsHitTestVisibleInChrome(minBtn, true);
    minBtn.Click += delegate { WindowState = WindowState.Minimized; };

    var closeBtn = new Button {
      Content = "✕",
      Width = 34, Height = 30,
      Margin = new Thickness(4, 0, 0, 0),
      Foreground = InkSecondary, FontSize = 11.5, Cursor = Cursors.Hand,
      ToolTip = "关闭或最小化到系统托盘",
      Template = MakeButtonTemplate(new CornerRadius(8), Brushes.Transparent, DangerHover, null, 0)
    };
    WindowChrome.SetIsHitTestVisibleInChrome(closeBtn, true);
    closeBtn.Click += delegate { Close(); };

    headerRight.Children.Add(minBtn);
    headerRight.Children.Add(closeBtn);
    Grid.SetColumn(headerRight, 1);
    header.Children.Add(headerRight);
    mainGrid.Children.Add(headerBorder);

    // ==================== SEGMENTED NAV BAR ====================
    var navWrap = new Grid { Margin = new Thickness(20, 12, 20, 0) };
    navWrap.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
    navWrap.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

    var segOuter = new Border {
      Background = BrushOf("#E8EEF7"),
      CornerRadius = new CornerRadius(12),
      Padding = new Thickness(3)
    };
    var segStack = new StackPanel { Orientation = Orientation.Horizontal };
    string[] tabTitles = new string[] { "开服总览", "数据与备份", "新手向导与排障", "运行日志" };
    for (int i = 0; i < 4; i++) {
      int idx = i;
      var btn = new Button {
        Content = tabTitles[i],
        Height = 32,
        Padding = new Thickness(16, 0, 16, 0),
        Margin = new Thickness(i == 0 ? 0 : 2, 0, 0, 0),
        FontSize = 12.5,
        FontWeight = FontWeights.SemiBold,
        Cursor = Cursors.Hand
      };
      btn.Click += delegate { SwitchTab(idx); };
      navButtons[i] = btn;
      segStack.Children.Add(btn);
    }
    segOuter.Child = segStack;
    navWrap.Children.Add(segOuter);

    // Mini right-side stepper strip
    var stepper = new StackPanel {
      Orientation = Orientation.Horizontal,
      HorizontalAlignment = HorizontalAlignment.Right,
      VerticalAlignment = VerticalAlignment.Center
    };
    string[] steps = new string[] { "1 开服", "2 扫码/发群", "3 建赛发码", "4 赛后备份" };
    for (int i = 0; i < 4; i++) {
      if (i > 0) {
        stepper.Children.Add(new TextBlock {
          Text = "›", FontSize = 13, Foreground = BrushOf("#94A3B8"),
          Margin = new Thickness(5, 0, 5, 0), VerticalAlignment = VerticalAlignment.Center
        });
      }
      var lbl = new TextBlock { Text = steps[i], FontSize = 11.5, FontWeight = FontWeights.Medium, Foreground = InkMuted };
      var badge = new Border {
        Background = BgCard,
        BorderBrush = BorderSubtle,
        BorderThickness = new Thickness(1),
        CornerRadius = new CornerRadius(12),
        Padding = new Thickness(10, 4, 10, 4),
        Child = lbl
      };
      stepBadges[i] = badge;
      stepLabels[i] = lbl;
      stepper.Children.Add(badge);
    }
    Grid.SetColumn(stepper, 1);
    navWrap.Children.Add(stepper);
    Grid.SetRow(navWrap, 1);
    mainGrid.Children.Add(navWrap);

    // ==================== TAB CONTENT CONTAINER ====================
    var tabHost = new Grid { Margin = new Thickness(20, 12, 20, 12) };
    Grid.SetRow(tabHost, 2);

    // ---------- TAB 0: OVERVIEW ----------
    var overviewGrid = new Grid();
    overviewGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1.36, GridUnitType.Star) });
    overviewGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(14) });
    overviewGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(0.94, GridUnitType.Star) });

    var leftCol = new StackPanel();

    // Card 1: Access & Share
    var accessStack = new StackPanel();
    var accessTitleRow = new Grid { Margin = new Thickness(0, 0, 0, 10) };
    accessTitleRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    accessTitleRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
    accessTitleRow.Children.Add(new TextBlock {
      Text = "比赛入口与发群分享",
      FontSize = 14,
      FontWeight = FontWeights.Bold,
      Foreground = InkPrimary,
      VerticalAlignment = VerticalAlignment.Center
    });
    copyNoticeBtn = MakePillButton("一键复制发群通知", BrandBlue, BrandBlueHover, Brushes.White, null, 30, new Thickness(12, 0, 12, 0), 12, FontWeights.SemiBold);
    copyNoticeBtn.Click += delegate { CopyGroupAnnouncement(); };
    Grid.SetColumn(copyNoticeBtn, 1);
    accessTitleRow.Children.Add(copyNoticeBtn);
    accessStack.Children.Add(accessTitleRow);

    // URL box
    var urlBoxInner = new Grid();
    urlBoxInner.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    urlBoxInner.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
    var urlInfo = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
    urlInfo.Children.Add(new TextBlock { Text = "选手访问网址（发给同局域网选手）", FontSize = 11, Foreground = InkMuted });
    urlText = new TextBlock {
      Text = "等待启动…",
      FontFamily = MonoFont,
      FontSize = 15,
      FontWeight = FontWeights.Bold,
      Foreground = InkPrimary,
      Margin = new Thickness(0, 3, 8, 0),
      TextTrimming = TextTrimming.CharacterEllipsis,
      Cursor = Cursors.Hand
    };
    urlText.MouseLeftButtonUp += delegate { if (!string.IsNullOrEmpty(localUrl)) OpenShellPath(localUrl); };
    localUrlSubText = new TextBlock { Text = "本机地址将在启动后显示", FontSize = 11, Foreground = InkMuted, Margin = new Thickness(0, 2, 0, 0) };
    urlInfo.Children.Add(urlText);
    urlInfo.Children.Add(localUrlSubText);
    urlBoxInner.Children.Add(urlInfo);

    var urlBtns = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
    copyUrlBtn = MakePillButton("复制", BrandBlueSoft, BrandBlueSoftHover, BrandBlue, null, 32, new Thickness(12, 0, 12, 0), 12, FontWeights.SemiBold);
    copyUrlBtn.Click += delegate { if (!string.IsNullOrEmpty(endpoint)) CopyText(endpoint, "已复制比赛网址"); };
    openUrlBtn = MakePillButton("打开", BgCard, BgSoft, InkPrimary, BorderSubtle, 32, new Thickness(12, 0, 12, 0), 12, FontWeights.SemiBold);
    openUrlBtn.Margin = new Thickness(6, 0, 0, 0);
    openUrlBtn.Click += delegate { if (!string.IsNullOrEmpty(localUrl)) OpenShellPath(localUrl); };
    urlBtns.Children.Add(copyUrlBtn);
    urlBtns.Children.Add(openUrlBtn);
    Grid.SetColumn(urlBtns, 1);
    urlBoxInner.Children.Add(urlBtns);

    accessStack.Children.Add(new Border {
      Background = BgCode,
      BorderBrush = BorderSubtle,
      BorderThickness = new Thickness(1),
      CornerRadius = new CornerRadius(12),
      Padding = new Thickness(13, 10, 11, 10),
      Child = urlBoxInner
    });

    // Invite Code box
    var codeBoxInner = new Grid();
    codeBoxInner.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    codeBoxInner.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
    var codeInfo = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
    codeInfo.Children.Add(new TextBlock { Text = "注册邀请码（新用户注册账号用，与赛内加入码分开）", FontSize = 11, Foreground = InkMuted });
    codeText = new TextBlock {
      Text = "—",
      FontFamily = MonoFont,
      FontSize = 16.5,
      FontWeight = FontWeights.Bold,
      Foreground = InkPrimary,
      Margin = new Thickness(0, 3, 8, 0)
    };
    codeInfo.Children.Add(codeText);
    codeBoxInner.Children.Add(codeInfo);

    var codeBtns = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
    copyCodeBtn = MakePillButton("复制", BrandBlueSoft, BrandBlueSoftHover, BrandBlue, null, 32, new Thickness(12, 0, 12, 0), 12, FontWeights.SemiBold);
    copyCodeBtn.Click += delegate { if (!string.IsNullOrEmpty(currentCode)) CopyText(currentCode, "已复制注册邀请码"); };
    editCodeBtn = MakePillButton("修改/换码", BgCard, BgSoft, InkPrimary, BorderSubtle, 32, new Thickness(10, 0, 10, 0), 12, FontWeights.SemiBold);
    editCodeBtn.Margin = new Thickness(6, 0, 0, 0);
    editCodeBtn.Click += delegate { OpenCodeEditorDialog(); };
    codeBtns.Children.Add(copyCodeBtn);
    codeBtns.Children.Add(editCodeBtn);
    Grid.SetColumn(codeBtns, 1);
    codeBoxInner.Children.Add(codeBtns);

    accessStack.Children.Add(new Border {
      Background = BgCode,
      BorderBrush = BorderSubtle,
      BorderThickness = new Thickness(1),
      CornerRadius = new CornerRadius(12),
      Padding = new Thickness(13, 10, 11, 10),
      Margin = new Thickness(0, 9, 0, 0),
      Child = codeBoxInner
    });

    leftCol.Children.Add(MakeCard(accessStack, new Thickness(16, 14, 16, 14), new Thickness(0, 0, 0, 12)));

    // Card 2: Network & Settings
    var cfgStack = new StackPanel();
    var cfgHeader = new Grid { Margin = new Thickness(0, 0, 0, 10) };
    cfgHeader.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    cfgHeader.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
    cfgHeader.Children.Add(new TextBlock { Text = "网络与开服设置", FontSize = 14, FontWeight = FontWeights.Bold, Foreground = InkPrimary });
    settingsHint = new TextBlock { Text = "可选择与手机同一局域网的网卡", FontSize = 11.5, Foreground = InkMuted, VerticalAlignment = VerticalAlignment.Center };
    Grid.SetColumn(settingsHint, 1);
    cfgHeader.Children.Add(settingsHint);
    cfgStack.Children.Add(cfgHeader);

    // Network row
    var netRow = new Grid { Margin = new Thickness(0, 0, 0, 10) };
    netRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(68) });
    netRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    netRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(8) });
    netRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
    netRow.Children.Add(new TextBlock { Text = "访问网络", FontSize = 12.5, Foreground = InkSecondary, VerticalAlignment = VerticalAlignment.Center });
    networkBox = new ComboBox { Height = 34, FontSize = 12.5, VerticalContentAlignment = VerticalAlignment.Center, Padding = new Thickness(10, 0, 8, 0) };
    Grid.SetColumn(networkBox, 1);
    netRow.Children.Add(networkBox);
    refreshNetBtn = MakePillButton("刷新网卡", BgSoft, BrandBlueSoft, InkPrimary, BorderSubtle, 34, new Thickness(12, 0, 12, 0), 12, FontWeights.SemiBold);
    refreshNetBtn.Click += delegate { RefreshNetworks(true); ShowToast("已刷新本机网卡列表", false); };
    Grid.SetColumn(refreshNetBtn, 3);
    netRow.Children.Add(refreshNetBtn);
    cfgStack.Children.Add(netRow);

    // Port row
    var portRow = new Grid { Margin = new Thickness(0, 0, 0, 12) };
    portRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(68) });
    portRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(100) });
    portRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    portRow.Children.Add(new TextBlock { Text = "起始端口", FontSize = 12.5, Foreground = InkSecondary, VerticalAlignment = VerticalAlignment.Center });
    portBox = new TextBox {
      Text = "8787",
      Height = 30,
      FontFamily = MonoFont,
      FontSize = 13,
      FontWeight = FontWeights.SemiBold,
      Foreground = InkPrimary,
      Background = Brushes.Transparent,
      VerticalContentAlignment = VerticalAlignment.Center,
      Padding = new Thickness(8, 0, 8, 0),
      BorderThickness = new Thickness(0)
    };
    var portBorder = new Border {
      Background = BgCode,
      BorderBrush = BorderStrong,
      BorderThickness = new Thickness(1),
      CornerRadius = new CornerRadius(9),
      Child = portBox
    };
    Grid.SetColumn(portBorder, 1);
    portRow.Children.Add(portBorder);
    var portNote = new TextBlock {
      Text = "  默认 8787，若被占用将自动顺延可用端口",
      FontSize = 11.5,
      Foreground = InkMuted,
      VerticalAlignment = VerticalAlignment.Center
    };
    Grid.SetColumn(portNote, 2);
    portRow.Children.Add(portNote);
    cfgStack.Children.Add(portRow);

    // Toggles
    var switchTpl = MakeSwitchTemplate();
    requireCodeToggle = new CheckBox {
      Content = "注册需要邀请码（建议开启，防止无关人员注册）",
      IsChecked = true,
      FontSize = 12.5,
      Foreground = InkPrimary,
      Margin = new Thickness(0, 2, 0, 8),
      Cursor = Cursors.Hand,
      Template = switchTpl
    };
    autoOpenToggle = new CheckBox {
      Content = "启动成功后自动打开主办方网页",
      IsChecked = true,
      FontSize = 12.5,
      Foreground = InkPrimary,
      Margin = new Thickness(0, 0, 0, 8),
      Cursor = Cursors.Hand,
      Template = switchTpl
    };
    trayToggle = new CheckBox {
      Content = "点关闭按钮时最小化到右下角托盘（防止比赛中误关）",
      IsChecked = true,
      FontSize = 12.5,
      Foreground = InkPrimary,
      Cursor = Cursors.Hand,
      Template = switchTpl
    };
    trayToggle.Click += delegate { SaveSettings(); };
    cfgStack.Children.Add(requireCodeToggle);
    cfgStack.Children.Add(autoOpenToggle);
    cfgStack.Children.Add(trayToggle);

    leftCol.Children.Add(MakeCard(cfgStack, new Thickness(16, 14, 16, 14), new Thickness(0)));
    overviewGrid.Children.Add(leftCol);

    // Right Column: QR Hero Card
    var qrCardStack = new Grid();
    qrCardStack.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
    qrCardStack.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
    qrCardStack.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
    qrCardStack.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

    var qrHeader = new StackPanel();
    qrHeader.Children.Add(new TextBlock {
      Text = "手机扫码入场",
      FontSize = 14.5,
      FontWeight = FontWeights.Bold,
      Foreground = InkPrimary,
      HorizontalAlignment = HorizontalAlignment.Center
    });
    qrCaption = new TextBlock {
      Text = "启动服务后自动生成局域网二维码",
      FontSize = 11.5,
      Foreground = InkMuted,
      HorizontalAlignment = HorizontalAlignment.Center,
      TextAlignment = TextAlignment.Center,
      Margin = new Thickness(0, 4, 0, 0),
      TextWrapping = TextWrapping.Wrap
    };
    qrHeader.Children.Add(qrCaption);
    qrCardStack.Children.Add(qrHeader);

    var qrCenter = new Grid { Margin = new Thickness(0, 14, 0, 14) };
    Grid.SetRow(qrCenter, 1);

    qrImage = new Image { Width = 212, Height = 212, Stretch = Stretch.Uniform };
    RenderOptions.SetBitmapScalingMode(qrImage, BitmapScalingMode.NearestNeighbor);
    qrFrame = new Border {
      Background = Brushes.White,
      BorderBrush = BorderSubtle,
      BorderThickness = new Thickness(1),
      CornerRadius = new CornerRadius(16),
      Padding = new Thickness(12),
      HorizontalAlignment = HorizontalAlignment.Center,
      VerticalAlignment = VerticalAlignment.Center,
      Visibility = Visibility.Collapsed,
      Child = qrImage
    };

    qrEmptyPanel = new StackPanel {
      VerticalAlignment = VerticalAlignment.Center,
      HorizontalAlignment = HorizontalAlignment.Center,
      Margin = new Thickness(14, 0, 14, 0)
    };
    var emptyBadge = new Border {
      Width = 58, Height = 58,
      CornerRadius = new CornerRadius(16),
      Background = BgSoft,
      HorizontalAlignment = HorizontalAlignment.Center,
      Margin = new Thickness(0, 0, 0, 12),
      Child = new TextBlock {
        Text = "QR", FontFamily = MonoFont, FontSize = 18, FontWeight = FontWeights.Bold,
        Foreground = BrandBlue, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center
      }
    };
    qrEmptyTitle = new TextBlock {
      Text = "等待服务启动",
      FontSize = 14, FontWeight = FontWeights.SemiBold, Foreground = InkPrimary,
      HorizontalAlignment = HorizontalAlignment.Center, TextAlignment = TextAlignment.Center
    };
    qrEmptySub = new TextBlock {
      Text = "连接 Wi-Fi 或局域网并启动服务后，选手可直接用手机扫码进入比赛页。",
      FontSize = 11.5, Foreground = InkMuted, Margin = new Thickness(0, 6, 0, 0),
      HorizontalAlignment = HorizontalAlignment.Center, TextAlignment = TextAlignment.Center, TextWrapping = TextWrapping.Wrap
    };
    qrEmptyPanel.Children.Add(emptyBadge);
    qrEmptyPanel.Children.Add(qrEmptyTitle);
    qrEmptyPanel.Children.Add(qrEmptySub);

    qrCenter.Children.Add(qrEmptyPanel);
    qrCenter.Children.Add(qrFrame);
    qrCardStack.Children.Add(qrCenter);

    var qrTip = new Border {
      Background = BgSoft,
      CornerRadius = new CornerRadius(10),
      Padding = new Thickness(10, 7, 10, 7),
      Margin = new Thickness(0, 0, 0, 12),
      Child = new TextBlock {
        Text = "比赛期间请勿休眠或关机，选手手机需与本电脑在同一可互访局域网。",
        FontSize = 11,
        Foreground = InkSecondary,
        TextWrapping = TextWrapping.Wrap,
        TextAlignment = TextAlignment.Center
      }
    };
    Grid.SetRow(qrTip, 2);
    qrCardStack.Children.Add(qrTip);

    var qrBtns = new Grid();
    qrBtns.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    qrBtns.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(8) });
    qrBtns.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    zoomQrBtn = MakePillButton("放大投屏", BrandBlueSoft, BrandBlueSoftHover, BrandBlue, null, 36, new Thickness(10, 0, 10, 0), 12.5, FontWeights.SemiBold);
    zoomQrBtn.Click += delegate { OpenQrProjectionDialog(); };
    saveQrBtn = MakePillButton("保存图片", BgCard, BgSoft, InkPrimary, BorderSubtle, 36, new Thickness(10, 0, 10, 0), 12.5, FontWeights.SemiBold);
    saveQrBtn.Click += delegate { SaveQrPng(); };
    Grid.SetColumn(zoomQrBtn, 0);
    Grid.SetColumn(saveQrBtn, 2);
    qrBtns.Children.Add(zoomQrBtn);
    qrBtns.Children.Add(saveQrBtn);
    Grid.SetRow(qrBtns, 3);
    qrCardStack.Children.Add(qrBtns);

    var rightCard = MakeCard(qrCardStack, new Thickness(18, 16, 18, 16), new Thickness(0));
    Grid.SetColumn(rightCard, 2);
    overviewGrid.Children.Add(rightCard);
    tabViews[0] = overviewGrid;
    tabHost.Children.Add(overviewGrid);

    // ---------- TAB 1: DATA & BACKUPS ----------
    var dataGrid = new Grid { Visibility = Visibility.Collapsed };
    dataGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
    dataGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });

    var statsRow = new Grid { Margin = new Thickness(0, 0, 0, 12) };
    for (int i = 0; i < 4; i++) {
      if (i > 0) statsRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(10) });
      statsRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    }
    dbStatUsers = CreateStatCard(statsRow, 0, "已注册账号", "—", "当前服务器独立保存");
    dbStatEvents = CreateStatCard(statsRow, 2, "赛事数量", "—", "含进行中与已归档");
    dbStatSize = CreateStatCard(statsRow, 4, "数据库大小", "—", "ninja.sqlite");
    dbStatBackups = CreateStatCard(statsRow, 6, "本地备份数", "0 份", "支持一键热备份");
    dataGrid.Children.Add(statsRow);

    var backupCardGrid = new Grid();
    backupCardGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
    backupCardGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });

    var bkHead = new Grid { Margin = new Thickness(0, 0, 0, 12) };
    bkHead.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    bkHead.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
    var bkTitleStack = new StackPanel();
    bkTitleStack.Children.Add(new TextBlock { Text = "历史在线备份", FontSize = 14.5, FontWeight = FontWeights.Bold, Foreground = InkPrimary });
    bkTitleStack.Children.Add(new TextBlock { Text = "每次热备份都会自动执行 SQLite 完整性校验（PRAGMA quick_check），赛后建议另存一份到 U 盘或桌面。", FontSize = 11.5, Foreground = InkMuted, Margin = new Thickness(0, 3, 0, 0) });
    bkHead.Children.Add(bkTitleStack);

    var bkBtns = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
    tabBackupBtn = MakePillButton("立即热备份", BrandBlue, BrandBlueHover, Brushes.White, null, 34, new Thickness(14, 0, 14, 0), 12, FontWeights.SemiBold);
    tabBackupBtn.Click += delegate { TriggerBackup(); };
    var openDirBtn = MakePillButton("打开数据目录", BgSoft, BrandBlueSoft, InkPrimary, BorderSubtle, 34, new Thickness(12, 0, 12, 0), 12, FontWeights.SemiBold);
    openDirBtn.Margin = new Thickness(8, 0, 0, 0);
    openDirBtn.Click += delegate { OpenShellPath(Data); };
    var refreshBkBtn = MakePillButton("刷新", BgCard, BgSoft, InkSecondary, BorderSubtle, 34, new Thickness(12, 0, 12, 0), 12, FontWeights.SemiBold);
    refreshBkBtn.Margin = new Thickness(8, 0, 0, 0);
    refreshBkBtn.Click += delegate { RefreshDataTab(); ShowToast("已刷新备份列表", false); };
    bkBtns.Children.Add(tabBackupBtn);
    bkBtns.Children.Add(openDirBtn);
    bkBtns.Children.Add(refreshBkBtn);
    Grid.SetColumn(bkBtns, 1);
    bkHead.Children.Add(bkBtns);
    backupCardGrid.Children.Add(bkHead);

    backupListPanel = new StackPanel();
    var bkScroll = new ScrollViewer {
      VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
      Content = backupListPanel
    };
    Grid.SetRow(bkScroll, 1);
    backupCardGrid.Children.Add(bkScroll);

    var bkCard = MakeCard(backupCardGrid, new Thickness(18, 16, 18, 14), new Thickness(0));
    Grid.SetRow(bkCard, 1);
    dataGrid.Children.Add(bkCard);
    tabViews[1] = dataGrid;
    tabHost.Children.Add(dataGrid);

    // ---------- TAB 2: QUICK GUIDE & DIAGNOSTICS ----------
    var guideScroll = new ScrollViewer { VerticalScrollBarVisibility = ScrollBarVisibility.Auto, Visibility = Visibility.Collapsed };
    var guideStack = new StackPanel();

    // 3 codes comparison
    var codesCardStack = new StackPanel();
    codesCardStack.Children.Add(new TextBlock { Text = "1 分钟分清「三个码」（新手最容易搞混）", FontSize = 14, FontWeight = FontWeights.Bold, Foreground = InkPrimary, Margin = new Thickness(0, 0, 0, 10) });
    var codesGrid = new Grid();
    codesGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    codesGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(10) });
    codesGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    codesGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(10) });
    codesGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    AddCodeExplainCard(codesGrid, 0, "① 注册邀请码", "在本开服窗口查看", "防止无关路人在你的服务器上注册账号；开启时，主办方、选手和裁判注册账号都需要填它。", BrandBlueSoft, BrandBlue);
    AddCodeExplainCard(codesGrid, 2, "② 选手加入码", "创建赛事后在网页生成", "只发给参赛选手！选手注册登录后，输入此码即可报名并进入本场比赛。", SuccessSoft, SuccessInk);
    AddCodeExplainCard(codesGrid, 4, "③ 裁判加入码", "创建赛事后在网页生成", "单独发给裁判和工作人员（切勿发选手群）！裁判输入后即可认领场次并录分。", WarnSoft, WarnInk);
    codesCardStack.Children.Add(codesGrid);
    guideStack.Children.Add(MakeCard(codesCardStack, new Thickness(16, 14, 16, 14), new Thickness(0, 0, 0, 12)));

    // Diagnostics card
    var diagCardStack = new StackPanel();
    var diagHead = new Grid { Margin = new Thickness(0, 0, 0, 10) };
    diagHead.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    diagHead.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
    var diagTitles = new StackPanel();
    diagTitles.Children.Add(new TextBlock { Text = "一键连通性自检与常见排障", FontSize = 14, FontWeight = FontWeights.Bold, Foreground = InkPrimary });
    diagTitles.Children.Add(new TextBlock { Text = "手机扫码打不开网页时，先点右侧按钮快速定位原因（只读检测，不改动系统设置）。", FontSize = 11.5, Foreground = InkMuted, Margin = new Thickness(0, 2, 0, 0) });
    diagHead.Children.Add(diagTitles);

    var diagBtns = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
    diagRunBtn = MakePillButton("立即自检", BrandBlue, BrandBlueHover, Brushes.White, null, 34, new Thickness(14, 0, 14, 0), 12, FontWeights.SemiBold);
    diagRunBtn.Click += delegate { RunDiagnostics(); };
    copyFwCmdBtn = MakePillButton("复制防火墙放行命令", BgSoft, BrandBlueSoft, InkPrimary, BorderSubtle, 34, new Thickness(12, 0, 12, 0), 12, FontWeights.SemiBold);
    copyFwCmdBtn.Margin = new Thickness(8, 0, 0, 0);
    copyFwCmdBtn.Click += delegate {
      string cmd = "New-NetFirewallRule -DisplayName \"Huoyingshe Tournament Server " + currentPort + "\" -Direction Inbound -Protocol TCP -LocalPort " + currentPort + " -Profile Private -Action Allow";
      CopyText(cmd, "已复制管理员 PowerShell 防火墙放行命令（端口 " + currentPort + "）");
    };
    diagBtns.Children.Add(diagRunBtn);
    diagBtns.Children.Add(copyFwCmdBtn);
    Grid.SetColumn(diagBtns, 1);
    diagHead.Children.Add(diagBtns);
    diagCardStack.Children.Add(diagHead);

    diagResultPanel = new StackPanel();
    diagResultPanel.Children.Add(new TextBlock {
      Text = "点击「立即自检」将检查：本地服务响应耗时、局域网/虚拟网卡绑定、数据库状态与防火墙提示。",
      FontSize = 12, Foreground = InkMuted
    });
    diagCardStack.Children.Add(new Border {
      Background = BgCode,
      BorderBrush = BorderSubtle,
      BorderThickness = new Thickness(1),
      CornerRadius = new CornerRadius(12),
      Padding = new Thickness(14, 11, 14, 11),
      Child = diagResultPanel
    });

    var tipsText = new TextBlock {
      Text = "手机连不上 3 步排查：① 确认手机与电脑连在同一个 Wi-Fi/路由器下（校园网/访客 Wi-Fi 常开启设备隔离，可改用手机热点或独立路由器）；② 确认「比赛网址」不是 127.0.0.1，且未选到 VMware/WSL 等虚拟网卡；③ 如 Windows 弹出防火墙提示，请勾选「专用网络」允许访问。",
      FontSize = 11.5,
      Foreground = InkSecondary,
      TextWrapping = TextWrapping.Wrap,
      Margin = new Thickness(0, 10, 0, 0),
      LineHeight = 19
    };
    diagCardStack.Children.Add(tipsText);
    guideStack.Children.Add(MakeCard(diagCardStack, new Thickness(16, 14, 16, 14), new Thickness(0)));

    guideScroll.Content = guideStack;
    tabViews[2] = guideScroll;
    tabHost.Children.Add(guideScroll);

    // ---------- TAB 3: LIVE LOGS ----------
    var logCardGrid = new Grid();
    logCardGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
    logCardGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });

    var logHead = new Grid { Margin = new Thickness(0, 0, 0, 10) };
    logHead.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    logHead.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
    var logTitleStack = new StackPanel();
    logTitleStack.Children.Add(new TextBlock { Text = "实时运行日志", FontSize = 14, FontWeight = FontWeights.Bold, Foreground = InkPrimary });
    logTitleStack.Children.Add(new TextBlock { Text = "异常报错与启动过程均同步记录在 data\\server.log，排查问题时可直接复制发给技术支持。", FontSize = 11.5, Foreground = InkMuted, Margin = new Thickness(0, 2, 0, 0) });
    logHead.Children.Add(logTitleStack);

    var logBtns = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
    var copyLogBtn = MakePillButton("复制日志", BrandBlueSoft, BrandBlueSoftHover, BrandBlue, null, 32, new Thickness(12, 0, 12, 0), 12, FontWeights.SemiBold);
    copyLogBtn.Click += delegate { CopyText(logViewer.Text ?? "", "已复制当前日志内容"); };
    var openLogBtn = MakePillButton("打开 server.log", BgCard, BgSoft, InkPrimary, BorderSubtle, 32, new Thickness(12, 0, 12, 0), 12, FontWeights.SemiBold);
    openLogBtn.Margin = new Thickness(8, 0, 0, 0);
    openLogBtn.Click += delegate {
      if (File.Exists(LogFile)) OpenShellPath(LogFile);
      else ShowToast("当前尚未生成 server.log 文件", false);
    };
    logBtns.Children.Add(copyLogBtn);
    logBtns.Children.Add(openLogBtn);
    Grid.SetColumn(logBtns, 1);
    logHead.Children.Add(logBtns);
    logCardGrid.Children.Add(logHead);

    logViewer = new TextBox {
      IsReadOnly = true,
      AcceptsReturn = true,
      TextWrapping = TextWrapping.Wrap,
      VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
      FontFamily = MonoFont,
      FontSize = 11.5,
      Background = DarkTerminal,
      Foreground = DarkTerminalInk,
      BorderThickness = new Thickness(0),
      Padding = new Thickness(12, 10, 12, 10)
    };
    var logBox = new Border {
      Background = DarkTerminal,
      CornerRadius = new CornerRadius(12),
      ClipToBounds = true,
      Child = logViewer
    };
    Grid.SetRow(logBox, 1);
    logCardGrid.Children.Add(logBox);

    var logCard = MakeCard(logCardGrid, new Thickness(16, 14, 16, 14), new Thickness(0));
    logCard.Visibility = Visibility.Collapsed;
    tabViews[3] = logCard;
    tabHost.Children.Add(logCard);

    mainGrid.Children.Add(tabHost);

    // ==================== BOTTOM ACTION DOCK ====================
    var dockGrid = new Grid();
    dockGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
    dockGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    dockGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

    var dockLeft = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
    primaryActionBtn = MakePillButton("启动服务", BrandBlue, BrandBlueHover, Brushes.White, null, 40, new Thickness(20, 0, 20, 0), 13, FontWeights.Bold);
    primaryActionBtn.Click += delegate { if (child == null) StartServer(); else StopServer(false); };

    restartBtn = MakePillButton("重启", BgSoft, BrandBlueSoft, InkPrimary, BorderSubtle, 40, new Thickness(14, 0, 14, 0), 12.5, FontWeights.SemiBold);
    restartBtn.Margin = new Thickness(8, 0, 0, 0);
    restartBtn.Click += delegate { RestartServer(); };

    dockOpenBtn = MakePillButton("打开赛事网页", BrandBlueSoft, BrandBlueSoftHover, BrandBlue, null, 40, new Thickness(15, 0, 15, 0), 12.5, FontWeights.SemiBold);
    dockOpenBtn.Margin = new Thickness(8, 0, 0, 0);
    dockOpenBtn.Click += delegate { if (!string.IsNullOrEmpty(localUrl)) OpenShellPath(localUrl); };

    dockBackupBtn = MakePillButton("立即备份", BgCard, BgSoft, InkPrimary, BorderSubtle, 40, new Thickness(14, 0, 14, 0), 12.5, FontWeights.SemiBold);
    dockBackupBtn.Margin = new Thickness(8, 0, 0, 0);
    dockBackupBtn.Click += delegate { TriggerBackup(); };

    dockLeft.Children.Add(primaryActionBtn);
    dockLeft.Children.Add(restartBtn);
    dockLeft.Children.Add(dockOpenBtn);
    dockLeft.Children.Add(dockBackupBtn);
    dockGrid.Children.Add(dockLeft);

    toastText = new TextBlock { FontSize = 12, FontWeight = FontWeights.Medium, Foreground = SuccessInk, VerticalAlignment = VerticalAlignment.Center };
    toastPill = new Border {
      Background = SuccessSoft,
      BorderBrush = SuccessBorder,
      BorderThickness = new Thickness(1),
      CornerRadius = new CornerRadius(14),
      Padding = new Thickness(13, 6, 13, 6),
      VerticalAlignment = VerticalAlignment.Center,
      Visibility = Visibility.Collapsed,
      Child = toastText
    };
    Grid.SetColumn(toastPill, 2);
    dockGrid.Children.Add(toastPill);

    var dockBar = new Border {
      Background = BgCard,
      BorderBrush = BorderSubtle,
      BorderThickness = new Thickness(0, 1, 0, 0),
      Padding = new Thickness(20, 0, 20, 0),
      Child = dockGrid
    };
    Grid.SetRow(dockBar, 3);
    mainGrid.Children.Add(dockBar);

    outer.Child = mainGrid;
    Content = outer;

    // Initialize state
    RefreshNetworks(false);
    LoadSettings();
    SwitchTab(0);
    SetState(false);
    AppendLog("开服面板已就绪，数据目录：" + Data);

    SourceInitialized += delegate {
      try {
        int pref = 2; // DWMWCP_ROUND on Windows 11
        DwmSetWindowAttribute(new WindowInteropHelper(this).Handle, 33, ref pref, sizeof(int));
      } catch { }
    };
    Loaded += delegate {
      InitTray();
      StartServer();
    };
    Closing += OnPanelClosing;
    Closed += delegate { DisposeTray(); };
  }

  TextBlock CreateStatCard(Grid parent, int col, string label, string value, string sub) {
    var valBlock = new TextBlock {
      Text = value,
      FontFamily = MonoFont,
      FontSize = 20,
      FontWeight = FontWeights.Bold,
      Foreground = InkPrimary,
      Margin = new Thickness(0, 4, 0, 2)
    };
    var sp = new StackPanel();
    sp.Children.Add(new TextBlock { Text = label, FontSize = 11.5, Foreground = InkMuted });
    sp.Children.Add(valBlock);
    sp.Children.Add(new TextBlock { Text = sub, FontSize = 11, Foreground = InkMuted });
    var card = MakeCard(sp, new Thickness(14, 12, 14, 12), new Thickness(0));
    Grid.SetColumn(card, col);
    parent.Children.Add(card);
    return valBlock;
  }

  void AddCodeExplainCard(Grid parent, int col, string title, string where, string desc, SolidColorBrush tagBg, SolidColorBrush tagFg) {
    var sp = new StackPanel();
    var pill = new Border {
      Background = tagBg,
      CornerRadius = new CornerRadius(7),
      Padding = new Thickness(8, 3, 8, 3),
      HorizontalAlignment = HorizontalAlignment.Left,
      Child = new TextBlock { Text = title, FontSize = 12, FontWeight = FontWeights.Bold, Foreground = tagFg }
    };
    sp.Children.Add(pill);
    sp.Children.Add(new TextBlock { Text = where, FontSize = 11, FontWeight = FontWeights.SemiBold, Foreground = InkPrimary, Margin = new Thickness(0, 7, 0, 4) });
    sp.Children.Add(new TextBlock { Text = desc, FontSize = 11.5, Foreground = InkSecondary, TextWrapping = TextWrapping.Wrap, LineHeight = 17.5 });
    var box = new Border {
      Background = BgCode,
      BorderBrush = BorderSubtle,
      BorderThickness = new Thickness(1),
      CornerRadius = new CornerRadius(12),
      Padding = new Thickness(12, 11, 12, 11),
      Child = sp
    };
    Grid.SetColumn(box, col);
    parent.Children.Add(box);
  }

  void SwitchTab(int index) {
    currentTab = index;
    for (int i = 0; i < 4; i++) {
      bool active = (i == index);
      tabViews[i].Visibility = active ? Visibility.Visible : Visibility.Collapsed;
      navButtons[i].Foreground = active ? InkPrimary : InkSecondary;
      navButtons[i].Template = MakeButtonTemplate(
        new CornerRadius(9),
        active ? BgCard : Brushes.Transparent,
        active ? BgCard : BrushOf("#DCE6F4"),
        null, 0);
    }
    if (index == 1) {
      if (child != null) Send("stats");
      RefreshDataTab();
    }
  }

  void ShowToast(string message, bool isWarn) {
    toastText.Text = (isWarn ? "⚠  " : "✓  ") + message;
    toastText.Foreground = isWarn ? WarnInk : SuccessInk;
    toastPill.Background = isWarn ? WarnSoft : SuccessSoft;
    toastPill.BorderBrush = isWarn ? WarnBorder : SuccessBorder;
    toastPill.Visibility = Visibility.Visible;
    toastTimer.Stop();
    toastTimer.Start();
  }

  void CopyText(string s, string okTip) {
    try {
      Clipboard.SetText(s);
      ShowToast(okTip, false);
    } catch {
      ShowToast("剪贴板被其他软件占用，请稍后重试", true);
    }
  }

  void OpenShellPath(string path) {
    try {
      Process.Start(new ProcessStartInfo(path) { UseShellExecute = true });
    } catch (Exception e) {
      ShowToast(e.Message, true);
    }
  }

  void AppendLog(string line) {
    string formatted = DateTime.Now.ToString("HH:mm:ss") + "  " + line;
    lock (logSync) {
      logLines.Add(formatted);
      if (logLines.Count > 400) logLines.RemoveAt(0);
      try {
        Directory.CreateDirectory(Data);
        File.AppendAllText(LogFile, DateTime.Now.ToString("s") + "  " + line + Environment.NewLine, Encoding.UTF8);
      } catch { }
    }
    Post(() => {
      if (logViewer != null) {
        string text;
        lock (logSync) text = string.Join(Environment.NewLine, logLines);
        logViewer.Text = text;
        logViewer.ScrollToEnd();
      }
    });
  }

  void Post(Action fn) {
    try {
      if (!Dispatcher.HasShutdownStarted && !Dispatcher.HasShutdownFinished) {
        Dispatcher.BeginInvoke(fn);
      }
    } catch { }
  }

  void RefreshNetworks(bool preserveSelected) {
    string prevIp = null;
    if (preserveSelected && networkBox.SelectedIndex >= 0 && networkBox.SelectedIndex < netOptions.Count) {
      prevIp = netOptions[networkBox.SelectedIndex].Ip;
    }
    netOptions.Clear();
    networkBox.Items.Clear();

    var found = new List<NetOption>();
    try {
      foreach (var n in NetworkInterface.GetAllNetworkInterfaces()
        .Where(x => x.OperationalStatus == OperationalStatus.Up && x.NetworkInterfaceType != NetworkInterfaceType.Loopback)) {
        bool hasGw = n.GetIPProperties().GatewayAddresses.Any(a => a.Address.AddressFamily == AddressFamily.InterNetwork);
        bool isVirt = LooksVirtualAdapter(n);
        string tag = FriendlyAdapterTag(n, isVirt);
        foreach (var u in n.GetIPProperties().UnicastAddresses) {
          byte[] b = u.Address.GetAddressBytes();
          string ip = u.Address.ToString();
          if (b.Length != 4) continue;
          bool isPriv = (b[0] == 10) || (b[0] == 192 && b[1] == 168) || (b[0] == 172 && b[1] >= 16 && b[1] <= 31);
          if (!isPriv || found.Any(o => o.Ip == ip)) continue;
          string prefix = (!isVirt && hasGw) ? "★ 推荐 · " : "";
          found.Add(new NetOption {
            Ip = ip,
            AdapterName = n.Name,
            IsLocal = false,
            IsVirtual = isVirt,
            HasGateway = hasGw,
            Display = prefix + tag + " (" + n.Name + ")  —  " + ip
          });
        }
      }
    } catch (Exception e) {
      AppendLog("读取网卡列表异常：" + e.Message);
    }

    found.Sort((a, b) => {
      int va = a.IsVirtual ? 1 : 0;
      int vb = b.IsVirtual ? 1 : 0;
      if (va != vb) return va.CompareTo(vb);
      int ga = a.HasGateway ? 0 : 1;
      int gb = b.HasGateway ? 0 : 1;
      if (ga != gb) return ga.CompareTo(gb);
      return string.Compare(a.Ip, b.Ip, StringComparison.Ordinal);
    });

    foreach (var item in found) {
      netOptions.Add(item);
      networkBox.Items.Add(item);
    }
    var localOpt = new NetOption { Ip = "127.0.0.1", AdapterName = "仅本机", IsLocal = true, Display = "仅本机访问  —  127.0.0.1（手机无法连入）" };
    netOptions.Add(localOpt);
    networkBox.Items.Add(localOpt);

    int targetIdx = 0;
    if (!string.IsNullOrEmpty(prevIp)) {
      int foundIdx = netOptions.FindIndex(o => o.Ip == prevIp);
      if (foundIdx >= 0) targetIdx = foundIdx;
    }
    networkBox.SelectedIndex = targetIdx;
  }

  void LoadSettings() {
    try {
      if (!File.Exists(Config)) return;
      string[] saved = File.ReadAllLines(Config, Encoding.UTF8);
      if (saved.Length >= 3) {
        int idx = netOptions.FindIndex(o => o.Ip == saved[0].Trim());
        if (idx >= 0) networkBox.SelectedIndex = idx;
        requireCodeToggle.IsChecked = saved[1].Trim() != "open";
        autoOpenToggle.IsChecked = saved[2].Trim() != "no";
      }
      if (saved.Length >= 4) {
        int p;
        if (int.TryParse(saved[3].Trim(), out p) && p >= 1024 && p <= 65535) portBox.Text = p.ToString();
      }
      if (saved.Length >= 5) {
        trayToggle.IsChecked = saved[4].Trim() != "no";
      }
    } catch { }
  }

  int ParsePreferredPort() {
    int p;
    if (int.TryParse((portBox.Text ?? "").Trim(), out p) && p >= 1024 && p <= 65535) return p;
    portBox.Text = "8787";
    return 8787;
  }

  void SaveSettings() {
    try {
      Directory.CreateDirectory(Data);
      string ip = (networkBox.SelectedIndex >= 0 && networkBox.SelectedIndex < netOptions.Count) ? netOptions[networkBox.SelectedIndex].Ip : "127.0.0.1";
      int p = ParsePreferredPort();
      File.WriteAllLines(Config, new string[] {
        ip,
        requireCodeToggle.IsChecked == true ? "code" : "open",
        autoOpenToggle.IsChecked == true ? "yes" : "no",
        p.ToString(),
        trayToggle.IsChecked == true ? "yes" : "no"
      }, new UTF8Encoding(false));
    } catch { }
  }

  void UpdateStepper(bool running) {
    for (int i = 0; i < 4; i++) {
      bool done = (i == 0 && running);
      bool highlight = (i == 0 && !running) || ((i == 1 || i == 2) && running);
      stepBadges[i].Background = done ? SuccessSoft : (highlight ? BrandBlueSoft : BgCard);
      stepBadges[i].BorderBrush = done ? SuccessBorder : (highlight ? BrushOf("#BFDBFE") : BorderSubtle);
      stepLabels[i].Foreground = done ? SuccessInk : (highlight ? BrandBlue : InkMuted);
    }
  }

  void UpdateHeaderMeta() {
    if (child != null && !string.IsNullOrEmpty(endpoint)) {
      TimeSpan up = DateTime.Now - startedAt;
      string elapsed = string.Format("{0:00}:{1:00}:{2:00}", (int)up.TotalHours, up.Minutes, up.Seconds);
      string counts = (statsUsers >= 0 && statsEvents >= 0)
        ? string.Format("  ·  账号 {0}  ·  赛事 {1}", statsUsers, statsEvents)
        : "";
      headerMeta.Text = string.Format("端口 {0}  ·  已运行 {1}{2}", currentPort, elapsed, counts);
    } else if (child != null) {
      headerMeta.Text = "正在启动本地服务并进行健康检查…";
    } else {
      headerMeta.Text = "服务已停止  ·  点击左下角「启动服务」随时开赛";
    }
  }

  void SetState(bool ready) {
    bool stopped = (child == null);
    networkBox.IsEnabled = stopped;
    refreshNetBtn.IsEnabled = stopped;
    portBox.IsEnabled = stopped;
    requireCodeToggle.IsEnabled = stopped;
    autoOpenToggle.IsEnabled = stopped;

    copyUrlBtn.IsEnabled = ready;
    openUrlBtn.IsEnabled = ready;
    dockOpenBtn.IsEnabled = ready;
    copyNoticeBtn.IsEnabled = ready;
    copyCodeBtn.IsEnabled = ready && !string.IsNullOrEmpty(currentCode);
    dockBackupBtn.IsEnabled = ready;
    tabBackupBtn.IsEnabled = ready;
    restartBtn.IsEnabled = ready;

    bool hasQr = ready && qrPngBytes != null && qrPngBytes.Length > 0;
    zoomQrBtn.IsEnabled = hasQr;
    saveQrBtn.IsEnabled = hasQr;

    primaryActionBtn.IsEnabled = ready || stopped;
    if (ready) {
      primaryActionBtn.Content = "停止服务";
      primaryActionBtn.Foreground = DangerInk;
      primaryActionBtn.Template = MakeButtonTemplate(new CornerRadius(11), DangerSoft, DangerHover, DangerBorder, 1);
      statusPill.Background = SuccessSoft;
      statusPill.BorderBrush = SuccessBorder;
      statusDot.Fill = SuccessDot;
      statusLabel.Text = "正在运行";
      statusLabel.Foreground = SuccessInk;
      settingsHint.Text = "服务运行中，修改网络或端口请先停止服务";
      uptimeTimer.Start();
    } else if (!stopped) {
      primaryActionBtn.Content = stopping ? "停止中…" : "启动中…";
      primaryActionBtn.Foreground = InkSecondary;
      primaryActionBtn.Template = MakeButtonTemplate(new CornerRadius(11), BgSoft, BgSoft, BorderSubtle, 1);
      statusPill.Background = BrandBlueSoft;
      statusPill.BorderBrush = BrushOf("#BFDBFE");
      statusDot.Fill = BrandBlue;
      statusLabel.Text = stopping ? "正在停止" : "正在启动";
      statusLabel.Foreground = BrandBlue;
      uptimeTimer.Stop();
    } else {
      primaryActionBtn.Content = "启动服务";
      primaryActionBtn.Foreground = Brushes.White;
      primaryActionBtn.Template = MakeButtonTemplate(new CornerRadius(11), BrandBlue, BrandBlueHover, null, 0);
      statusPill.Background = BgSoft;
      statusPill.BorderBrush = BorderSubtle;
      statusDot.Fill = InkMuted;
      statusLabel.Text = "已停止";
      statusLabel.Foreground = InkSecondary;
      settingsHint.Text = "请选择与选手手机同一局域网的网卡";
      urlText.Text = "服务未启动";
      localUrlSubText.Text = "点击左下角「启动服务」即可生成比赛网址";
      codeText.Text = requireCodeToggle.IsChecked == true ? (ReadOrCreateCodeSafe() ?? "—") : "已开放注册（无需邀请码）";
      qrFrame.Visibility = Visibility.Collapsed;
      qrEmptyPanel.Visibility = Visibility.Visible;
      qrEmptyTitle.Text = "等待服务启动";
      qrEmptySub.Text = "启动服务并连接局域网后，此处会自动生成高清扫码入场二维码。";
      qrCaption.Text = "启动后自动生成局域网二维码";
      qrPngBytes = null;
      endpoint = null;
      localUrl = null;
      uptimeTimer.Stop();
    }

    UpdateStepper(ready);
    UpdateHeaderMeta();
    RefreshDataTab();
  }

  string ReadOrCreateCodeSafe() {
    try { return ReadOrCreateCode(); } catch { return null; }
  }

  void StartServer() {
    if (child != null || restoring) return;
    NetOption opt = (networkBox.SelectedIndex >= 0 && networkBox.SelectedIndex < netOptions.Count)
      ? netOptions[networkBox.SelectedIndex]
      : new NetOption { Ip = "127.0.0.1", IsLocal = true, Display = "仅本机" };
    string host = opt.Ip;
    int prefPort = ParsePreferredPort();
    stopping = false;
    SaveSettings();

    try {
      string nodeExe = System.IO.Path.Combine(AppDir, "runtime", "node.exe");
      var psi = new ProcessStartInfo(nodeExe,
        "--disable-warning=ExperimentalWarning server/panel-server.mjs " + host + " " + (requireCodeToggle.IsChecked == true ? "code" : "open") + " " + prefPort);
      psi.WorkingDirectory = AppDir;
      psi.UseShellExecute = false;
      psi.CreateNoWindow = true;
      psi.RedirectStandardInput = true;
      psi.RedirectStandardOutput = true;
      psi.RedirectStandardError = true;
      psi.StandardOutputEncoding = Encoding.UTF8;
      psi.StandardErrorEncoding = Encoding.UTF8;
      string[] clearKeys = new string[] { "NODE_OPTIONS", "NODE_PATH", "TRUST_PROXY", "ALLOWED_ORIGINS", "PUBLIC_REGISTRATION_CODE" };
      for (int i = 0; i < clearKeys.Length; i++) psi.EnvironmentVariables.Remove(clearKeys[i]);
      psi.EnvironmentVariables["NODE_ENV"] = "production";
      psi.EnvironmentVariables["HYS_DATA"] = Data;

      var proc = new Process { StartInfo = psi, EnableRaisingEvents = true };
      proc.OutputDataReceived += (s, e) => {
        if (e.Data != null) Post(() => { if (child == proc && !stopping) Received(e.Data, opt); });
      };
      proc.ErrorDataReceived += (s, e) => {
        if (e.Data != null) AppendLog("[STDERR] " + e.Data);
      };
      proc.Exited += (s, e) => Post(() => {
        if (proc != child) return;
        child = null;
        proc.Dispose();
        bool doRestart = restarting;
        restarting = false;
        SetState(false);
        if (doRestart) {
          AppendLog("正在重新启动服务…");
          StartServer();
        } else if (stopping) {
          AppendLog("服务已安全停止，所有赛事数据均已保存。");
          ShowToast("服务已安全停止，数据已保留", false);
        } else {
          AppendLog("服务意外退出，请检查网络或端口占用。");
          ShowToast("启动失败或服务退出，请切到「运行日志」查看原因", true);
        }
      });

      child = proc;
      SetState(false);
      AppendLog(string.Format("正在启动服务（监听 {0}:{1}，模式 {2}）…", host, prefPort, requireCodeToggle.IsChecked == true ? "邀请码注册" : "开放注册"));
      proc.Start();
      proc.BeginOutputReadLine();
      proc.BeginErrorReadLine();
    } catch (Exception e) {
      AppendLog("启动进程失败：" + e.Message);
      if (child != null) child.Dispose();
      child = null;
      SetState(false);
      ShowToast("启动失败：" + e.Message, true);
    }
  }

  void Received(string message, NetOption opt) {
    string[] parts = message.Split('\t');
    if (parts[0] == "READY" && parts.Length >= 4) {
      int p;
      currentPort = int.TryParse(parts[1], out p) ? p : 8787;
      currentCode = parts[2] ?? "";
      localUrl = "http://127.0.0.1:" + currentPort + "/";
      endpoint = "http://" + opt.Ip + ":" + currentPort + "/";
      startedAt = DateTime.Now;

      urlText.Text = endpoint;
      localUrlSubText.Text = opt.IsLocal
        ? "当前为仅本机访问模式，选手手机无法连接"
        : ("本机访问：" + localUrl + (opt.IsVirtual ? "   ⚠ 疑似虚拟网卡，请确认手机能连上" : ""));
      codeText.Text = string.IsNullOrEmpty(currentCode) ? "已开放注册（无需邀请码）" : currentCode;

      if (!opt.IsLocal) {
        try {
          using (var ms = new MemoryStream(Convert.FromBase64String(parts[3]))) {
            var bmp = new BitmapImage();
            bmp.BeginInit();
            bmp.CacheOption = BitmapCacheOption.OnLoad;
            bmp.StreamSource = ms;
            bmp.EndInit();
            bmp.Freeze();
            var encoder = new PngBitmapEncoder();
            encoder.Frames.Add(BitmapFrame.Create(bmp));
            using (var png = new MemoryStream()) {
              encoder.Save(png);
              qrPngBytes = png.ToArray();
            }
            qrImage.Source = bmp;
          }
          qrEmptyPanel.Visibility = Visibility.Collapsed;
          qrFrame.Visibility = Visibility.Visible;
          qrCaption.Text = "网卡：" + opt.AdapterName + "  ·  同一局域网扫码即进";
        } catch (Exception ex) {
          AppendLog("二维码解码失败：" + ex.Message);
        }
      } else {
        qrPngBytes = null;
        qrFrame.Visibility = Visibility.Collapsed;
        qrEmptyPanel.Visibility = Visibility.Visible;
        qrEmptyTitle.Text = "当前为「仅本机访问」";
        qrEmptySub.Text = "仅本电脑浏览器可用。如需让选手手机扫码参赛，请先点「停止服务」，在左侧切换为 Wi-Fi 或局域网网卡后再启动。";
        qrCaption.Text = "仅本机模式不显示手机二维码";
      }

      SetState(true);
      AppendLog("服务启动成功：" + endpoint);
      ShowToast("服务已就绪！点击「一键复制发群通知」即可开赛", false);
      if (autoOpenToggle.IsChecked == true) OpenShellPath(localUrl);
    } else if (parts[0] == "STATS" && parts.Length >= 3) {
      int u, ev;
      if (int.TryParse(parts[1], out u)) statsUsers = u;
      if (int.TryParse(parts[2], out ev)) statsEvents = ev;
      UpdateHeaderMeta();
      RefreshDataTab();
    } else if (parts[0] == "BACKUP" && parts.Length >= 2) {
      dockBackupBtn.IsEnabled = true;
      tabBackupBtn.IsEnabled = true;
      string extra = parts.Length >= 3 ? (" (" + FormatSize(long.Parse(parts[2])) + ")") : "";
      AppendLog("在线热备份成功（PRAGMA quick_check 通过）：" + parts[1] + extra);
      ShowToast("备份完成并通过校验：" + parts[1], false);
      RefreshDataTab();
    } else if (parts[0] == "ERROR" && parts.Length >= 2) {
      dockBackupBtn.IsEnabled = (child != null);
      tabBackupBtn.IsEnabled = (child != null);
      AppendLog("[ERROR] " + parts[1]);
      ShowToast(parts[1], true);
    } else {
      AppendLog(message);
    }
  }

  void Send(string msg) {
    try {
      if (child != null) {
        child.StandardInput.WriteLine(msg);
        child.StandardInput.Flush();
      }
    } catch (Exception e) {
      AppendLog("发送控制指令失败：" + e.Message);
    }
  }

  void TriggerBackup() {
    if (child == null) return;
    dockBackupBtn.IsEnabled = false;
    tabBackupBtn.IsEnabled = false;
    Send("backup");
  }

  bool ConfirmStop() {
    return MessageBox.Show(this,
      "停止服务后，已连接的选手和裁判将暂时无法操作，但所有比赛进度、BP 记录和账号都会完整保留。\n\n确定要停止服务吗？",
      "停止赛事服务？", MessageBoxButton.OKCancel, MessageBoxImage.Question) == MessageBoxResult.OK;
  }

  void StopServer(bool skipConfirm) {
    if (child == null || stopping) return;
    if (!skipConfirm && !ConfirmStop()) return;
    stopping = true;
    SetState(false);
    Send("stop");
  }

  void RestartServer() {
    if (child == null || stopping) return;
    restarting = true;
    stopping = true;
    SetState(false);
    Send("stop");
  }

  void CopyGroupAnnouncement() {
    if (string.IsNullOrEmpty(endpoint)) return;
    var sb = new StringBuilder();
    sb.AppendLine("【火影社赛事入口】");
    sb.AppendLine("比赛网址：" + endpoint);
    if (!string.IsNullOrEmpty(currentCode)) {
      sb.AppendLine("注册邀请码：" + currentCode);
      sb.AppendLine("参赛步骤：连同一局域网 → 手机浏览器打开网址 → 用「注册邀请码」注册账号 → 登录后输入裁判发的「选手加入码」加入比赛");
    } else {
      sb.AppendLine("注册方式：已开放注册（无需注册邀请码）");
      sb.AppendLine("参赛步骤：连同一局域网 → 手机浏览器打开网址 → 注册账号 → 登录后输入裁判发的「选手加入码」加入比赛");
    }
    CopyText(sb.ToString().TrimEnd(), "已复制发群通知，直接粘贴到微信/QQ群即可！");
  }

  void SaveQrPng() {
    if (qrPngBytes == null || qrPngBytes.Length == 0) return;
    var dlg = new SaveFileDialog {
      Title = "保存比赛扫码二维码",
      Filter = "PNG 图片 (*.png)|*.png",
      FileName = "火影社比赛入场二维码.png",
      InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory)
    };
    if (dlg.ShowDialog(this) == true) {
      try {
        File.WriteAllBytes(dlg.FileName, qrPngBytes);
        ShowToast("二维码已保存到：" + System.IO.Path.GetFileName(dlg.FileName), false);
      } catch (Exception ex) {
        ShowToast("保存失败：" + ex.Message, true);
      }
    }
  }

  void OpenQrProjectionDialog() {
    if (qrPngBytes == null || qrPngBytes.Length == 0) return;
    var win = new Window {
      Title = "扫码入场 · 大屏投屏视图",
      Owner = this,
      Width = 520,
      Height = 620,
      WindowStartupLocation = WindowStartupLocation.CenterOwner,
      Background = BgCard,
      ResizeMode = ResizeMode.CanResize,
      FontFamily = UiFont
    };
    if (logoImage != null) win.Icon = logoImage;

    var sp = new StackPanel { VerticalAlignment = VerticalAlignment.Center, HorizontalAlignment = HorizontalAlignment.Center, Margin = new Thickness(28) };
    sp.Children.Add(new TextBlock {
      Text = "火影社赛事 · 手机扫码参赛",
      FontSize = 22, FontWeight = FontWeights.Bold, Foreground = InkPrimary, HorizontalAlignment = HorizontalAlignment.Center
    });
    sp.Children.Add(new TextBlock {
      Text = "请先连接现场同一 Wi-Fi，再用手机浏览器或相机扫一扫",
      FontSize = 13, Foreground = InkSecondary, Margin = new Thickness(0, 6, 0, 18), HorizontalAlignment = HorizontalAlignment.Center
    });
    var bigQr = new Image { Source = qrImage.Source, Width = 320, Height = 320, Stretch = Stretch.Uniform };
    RenderOptions.SetBitmapScalingMode(bigQr, BitmapScalingMode.NearestNeighbor);
    sp.Children.Add(new Border {
      Background = Brushes.White, BorderBrush = BorderSubtle, BorderThickness = new Thickness(1),
      CornerRadius = new CornerRadius(20), Padding = new Thickness(16), HorizontalAlignment = HorizontalAlignment.Center,
      Child = bigQr
    });
    sp.Children.Add(new TextBlock {
      Text = endpoint ?? "",
      FontFamily = MonoFont, FontSize = 19, FontWeight = FontWeights.Bold, Foreground = BrandBlue,
      Margin = new Thickness(0, 18, 0, 6), HorizontalAlignment = HorizontalAlignment.Center
    });
    if (!string.IsNullOrEmpty(currentCode)) {
      sp.Children.Add(new Border {
        Background = BrandBlueSoft, CornerRadius = new CornerRadius(10), Padding = new Thickness(16, 7, 16, 7),
        HorizontalAlignment = HorizontalAlignment.Center, Margin = new Thickness(0, 4, 0, 0),
        Child = new TextBlock {
          Text = "注册邀请码：" + currentCode,
          FontFamily = MonoFont, FontSize = 17, FontWeight = FontWeights.Bold, Foreground = InkPrimary
        }
      });
    }
    win.Content = sp;
    win.ShowDialog();
  }

  void OpenCodeEditorDialog() {
    string existing = ReadOrCreateCodeSafe() ?? "";
    var dlg = new Window {
      Title = "修改注册邀请码",
      Owner = this,
      Width = 440,
      Height = 264,
      ResizeMode = ResizeMode.NoResize,
      WindowStartupLocation = WindowStartupLocation.CenterOwner,
      Background = BgCanvas,
      FontFamily = UiFont
    };
    if (logoImage != null) dlg.Icon = logoImage;

    var stack = new StackPanel { Margin = new Thickness(20) };
    stack.Children.Add(new TextBlock { Text = "自定义或随机更换注册邀请码", FontSize = 15, FontWeight = FontWeights.Bold, Foreground = InkPrimary });
    stack.Children.Add(new TextBlock { Text = "支持 4–32 位字母、数字、下划线或短横线（例如 MUYE2026）。", FontSize = 12, Foreground = InkMuted, Margin = new Thickness(0, 4, 0, 12) });

    var row = new Grid();
    row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
    row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(8) });
    row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
    var box = new TextBox {
      Text = existing,
      Height = 38,
      FontFamily = MonoFont,
      FontSize = 15,
      FontWeight = FontWeights.Bold,
      VerticalContentAlignment = VerticalAlignment.Center,
      Padding = new Thickness(12, 0, 12, 0),
      BorderBrush = BorderStrong,
      BorderThickness = new Thickness(1)
    };
    var randBtn = MakePillButton("随机生成", BgSoft, BrandBlueSoft, BrandBlue, BorderSubtle, 38, new Thickness(14, 0, 14, 0), 12, FontWeights.SemiBold);
    randBtn.Click += delegate { box.Text = GenerateRandomCode(); };
    Grid.SetColumn(randBtn, 2);
    row.Children.Add(box);
    row.Children.Add(randBtn);
    stack.Children.Add(row);

    var errText = new TextBlock { Text = "", FontSize = 11.5, Foreground = DangerInk, Margin = new Thickness(0, 8, 0, 0) };
    stack.Children.Add(errText);

    var note = new TextBlock {
      Text = child != null ? "保存后需要短暂重启服务以让新邀请码生效（比赛数据不会丢失）。" : "保存后将在下次启动服务时生效。",
      FontSize = 11.5, Foreground = InkSecondary, Margin = new Thickness(0, 4, 0, 14), TextWrapping = TextWrapping.Wrap
    };
    stack.Children.Add(note);

    var btns = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right };
    var cancel = MakePillButton("取消", BgCard, BgSoft, InkSecondary, BorderSubtle, 36, new Thickness(16, 0, 16, 0), 12.5, FontWeights.SemiBold);
    cancel.Click += delegate { dlg.Close(); };
    var save = MakePillButton(child != null ? "保存并重启生效" : "保存邀请码", BrandBlue, BrandBlueHover, Brushes.White, null, 36, new Thickness(18, 0, 18, 0), 12.5, FontWeights.Bold);
    save.Margin = new Thickness(8, 0, 0, 0);
    save.Click += delegate {
      string next = (box.Text ?? "").Trim();
      if (!Regex.IsMatch(next, "^[a-zA-Z0-9_-]{4,32}$")) {
        errText.Text = "格式不符合要求：请填写 4–32 位字母、数字、下划线或短横线。";
        return;
      }
      try {
        Directory.CreateDirectory(Data);
        File.WriteAllText(RegFile, next, new UTF8Encoding(false));
        requireCodeToggle.IsChecked = true;
        SaveSettings();
        dlg.Close();
        if (child != null) {
          AppendLog("已更新注册邀请码，正在重启服务以生效…");
          RestartServer();
        } else {
          codeText.Text = next;
          ShowToast("注册邀请码已更新为 " + next, false);
        }
      } catch (Exception ex) {
        errText.Text = "写入失败：" + ex.Message;
      }
    };
    btns.Children.Add(cancel);
    btns.Children.Add(save);
    stack.Children.Add(btns);

    dlg.Content = stack;
    dlg.ShowDialog();
  }

  void RefreshDataTab() {
    if (dbStatUsers == null) return;
    dbStatUsers.Text = statsUsers >= 0 ? (statsUsers + " 人") : "—";
    dbStatEvents.Text = statsEvents >= 0 ? (statsEvents + " 场") : "—";
    if (File.Exists(DbFile)) {
      var fi = new FileInfo(DbFile);
      dbStatSize.Text = FormatSize(fi.Length);
    } else {
      dbStatSize.Text = "尚未创建";
    }

    backupListPanel.Children.Clear();
    FileInfo[] files = Directory.Exists(BackupsDir)
      ? new DirectoryInfo(BackupsDir).GetFiles("*.sqlite").OrderByDescending(f => f.LastWriteTimeUtc).ToArray()
      : new FileInfo[0];
    dbStatBackups.Text = files.Length + " 份";

    if (files.Length == 0) {
      backupListPanel.Children.Add(new Border {
        Background = BgCode, BorderBrush = BorderSubtle, BorderThickness = new Thickness(1),
        CornerRadius = new CornerRadius(12), Padding = new Thickness(16, 22, 16, 22),
        Child = new TextBlock {
          Text = "暂无备份记录。服务运行后点击右上角「立即热备份」，即可一键生成经过完整性校验的 SQLite 备份。",
          FontSize = 12, Foreground = InkMuted, HorizontalAlignment = HorizontalAlignment.Center
        }
      });
      return;
    }

    foreach (var f in files.Take(30)) {
      var fileCopy = f;
      var row = new Grid();
      row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
      row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

      var info = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
      info.Children.Add(new TextBlock { Text = fileCopy.Name, FontFamily = MonoFont, FontSize = 12.5, FontWeight = FontWeights.SemiBold, Foreground = InkPrimary });
      info.Children.Add(new TextBlock {
        Text = fileCopy.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss") + "   ·   " + FormatSize(fileCopy.Length),
        FontSize = 11, Foreground = InkMuted, Margin = new Thickness(0, 2, 0, 0)
      });
      row.Children.Add(info);

      var actions = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
      var exportBtn = MakePillButton("另存一份", BrandBlueSoft, BrandBlueSoftHover, BrandBlue, null, 30, new Thickness(11, 0, 11, 0), 11.5, FontWeights.SemiBold);
      exportBtn.Click += delegate { ExportBackup(fileCopy); };
      var restoreBtn = MakePillButton("恢复此备份", BgCard, WarnSoft, WarnInk, WarnBorder, 30, new Thickness(11, 0, 11, 0), 11.5, FontWeights.SemiBold);
      restoreBtn.Margin = new Thickness(6, 0, 0, 0);
      restoreBtn.IsEnabled = (child == null);
      restoreBtn.ToolTip = child == null ? "恢复前会自动备份当前数据库" : "请先点左下角「停止服务」，再执行恢复";
      restoreBtn.Click += delegate { RestoreBackup(fileCopy); };

      actions.Children.Add(exportBtn);
      actions.Children.Add(restoreBtn);
      Grid.SetColumn(actions, 1);
      row.Children.Add(actions);

      backupListPanel.Children.Add(new Border {
        Background = BgCode,
        BorderBrush = BorderSubtle,
        BorderThickness = new Thickness(1),
        CornerRadius = new CornerRadius(11),
        Padding = new Thickness(13, 9, 11, 9),
        Margin = new Thickness(0, 0, 0, 8),
        Child = row
      });
    }
  }

  void ExportBackup(FileInfo file) {
    var dlg = new SaveFileDialog {
      Title = "另存赛事数据库备份",
      Filter = "SQLite 数据库 (*.sqlite)|*.sqlite",
      FileName = file.Name,
      InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory)
    };
    if (dlg.ShowDialog(this) == true) {
      try {
        File.Copy(file.FullName, dlg.FileName, true);
        ShowToast("已导出备份到：" + System.IO.Path.GetFileName(dlg.FileName), false);
      } catch (Exception ex) {
        ShowToast("导出失败：" + ex.Message, true);
      }
    }
  }

  bool restoring;
  static void RestoreChecked(string fileName) {
    var psi = new ProcessStartInfo(System.IO.Path.Combine(AppDir, "runtime", "node.exe"),
      "--disable-warning=ExperimentalWarning server/panel-server.mjs --restore");
    psi.WorkingDirectory = AppDir;
    psi.UseShellExecute = false;
    psi.CreateNoWindow = true;
    psi.RedirectStandardInput = psi.RedirectStandardError = true;
    psi.StandardErrorEncoding = Encoding.UTF8;
    psi.EnvironmentVariables.Remove("NODE_OPTIONS");
    psi.EnvironmentVariables.Remove("NODE_PATH");
    psi.EnvironmentVariables["HYS_DATA"] = Data;
    using (var p = Process.Start(psi)) {
      p.StandardInput.WriteLine(fileName);
      p.StandardInput.Close();
      string error = p.StandardError.ReadToEnd();
      p.WaitForExit();
      if (p.ExitCode != 0) throw new IOException("备份校验或写入失败，原数据库已保留。 " + error.Trim());
    }
  }

  async void RestoreBackup(FileInfo file) {
    if (child != null) {
      ShowToast("请先停止服务再执行恢复", true);
      return;
    }
    var r = MessageBox.Show(this,
      "即将把赛事数据库恢复为：\n" + file.Name + "\n\n系统会先自动把当前的 ninja.sqlite 另存为安全备份，确保可回退。\n确定继续吗？",
      "恢复赛事数据", MessageBoxButton.OKCancel, MessageBoxImage.Warning);
    if (r != MessageBoxResult.OK || child != null || restoring) return;
    restoring = true;
    IsEnabled = false;
    try {
      await Task.Run(() => RestoreChecked(file.Name));
      AppendLog("已从备份恢复数据库：" + file.Name);
      RefreshDataTab();
      ShowToast("数据已恢复！点击「启动服务」即可生效", false);
    } catch (Exception ex) {
      AppendLog("恢复备份失败：" + ex.Message);
      ShowToast("备份校验或写入失败，已保留原数据。请查看运行日志。", true);
    } finally {
      restoring = false;
      IsEnabled = true;
    }
  }

  void RunDiagnostics() {
    diagRunBtn.IsEnabled = false;
    diagResultPanel.Children.Clear();
    diagResultPanel.Children.Add(new TextBlock { Text = "正在执行本机与网络自检…", FontSize = 12, Foreground = BrandBlue });

    NetOption opt = (networkBox.SelectedIndex >= 0 && networkBox.SelectedIndex < netOptions.Count) ? netOptions[networkBox.SelectedIndex] : null;
    string testUrl = localUrl;
    bool running = (child != null && !string.IsNullOrEmpty(testUrl));
    int lanCount = netOptions.Count(o => !o.IsLocal);
    string curEndpoint = endpoint;
    int curPort = currentPort;

    Task.Run(() => {
      var list = new List<Tuple<string, string, string>>();
      if (running) {
        try {
          var sw = Stopwatch.StartNew();
          var req = (HttpWebRequest)WebRequest.Create(testUrl + "api/health");
          req.Proxy = null;
          req.AllowAutoRedirect = false;
          req.Timeout = 3000;
          using (var resp = (HttpWebResponse)req.GetResponse())
          using (var sr = new StreamReader(resp.GetResponseStream())) {
            string body = sr.ReadToEnd();
            sw.Stop();
            if (resp.StatusCode == HttpStatusCode.OK && body.Contains("\"ok\":true")) {
              list.Add(Tuple.Create("OK", "本地服务健康检查通过", string.Format("{0}api/health 正常响应（耗时 {1} ms）", testUrl, sw.ElapsedMilliseconds)));
            } else {
              list.Add(Tuple.Create("ERR", "本地服务响应异常", "HTTP " + (int)resp.StatusCode));
            }
          }
        } catch (Exception ex) {
          list.Add(Tuple.Create("ERR", "本地服务无法访问", ex.Message));
        }
      } else {
        list.Add(Tuple.Create("WARN", "服务当前未启动", "请先点击左下角「启动服务」再测试连通性。"));
      }

      if (opt == null || opt.IsLocal) {
        list.Add(Tuple.Create("WARN", "当前为仅本机模式（127.0.0.1）", "仅本电脑可访问，选手手机无法连接；如需局域网办赛请停服后切换真实 Wi-Fi/有线网卡。"));
      } else if (opt.IsVirtual) {
        list.Add(Tuple.Create("WARN", "所选网卡疑似虚拟网卡：" + opt.AdapterName, "手机通常无法连接 VMware/WSL/Hyper-V 网卡，建议切换带「★ 推荐」标记的物理网卡。"));
      } else {
        list.Add(Tuple.Create("OK", "已绑定局域网网卡：" + opt.AdapterName + " (" + opt.Ip + ")", "选手手机连入同一 Wi-Fi 后即可访问 " + (curEndpoint ?? ("http://" + opt.Ip + ":" + curPort + "/"))));
      }

      if (lanCount > 1) {
        list.Add(Tuple.Create("INFO", "检测到本机共有 " + lanCount + " 张局域网网卡", "如果手机扫码打不开，可停服后在「访问网络」中切换另一张网卡再试。"));
      }

      if (File.Exists(DbFile)) {
        list.Add(Tuple.Create("OK", "赛事数据库文件正常", "路径：data\\ninja.sqlite（" + FormatSize(new FileInfo(DbFile).Length) + "）"));
      } else {
        list.Add(Tuple.Create("INFO", "尚未创建赛事数据库", "首次启动服务后会自动创建 ninja.sqlite。"));
      }

      Post(() => {
        diagResultPanel.Children.Clear();
        foreach (var item in list) {
          SolidColorBrush fg = item.Item1 == "OK" ? SuccessInk : (item.Item1 == "ERR" ? DangerInk : (item.Item1 == "WARN" ? WarnInk : BrandBlue));
          string sym = item.Item1 == "OK" ? "✓" : (item.Item1 == "ERR" ? "✕" : (item.Item1 == "WARN" ? "⚠" : "ℹ"));
          var row = new StackPanel { Margin = new Thickness(0, 0, 0, 7) };
          row.Children.Add(new TextBlock { Text = sym + "  " + item.Item2, FontSize = 12.5, FontWeight = FontWeights.SemiBold, Foreground = fg });
          row.Children.Add(new TextBlock { Text = "    " + item.Item3, FontSize = 11.5, Foreground = InkSecondary, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 1, 0, 0) });
          diagResultPanel.Children.Add(row);
        }
        diagRunBtn.IsEnabled = true;
      });
    });
  }

  void InitTray() {
    try {
      if (trayIcon != null) return;
      System.Drawing.Icon sysIcon = System.Drawing.Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location);
      if (sysIcon == null) sysIcon = System.Drawing.SystemIcons.Application;
      var menu = new System.Windows.Forms.ContextMenuStrip();
      menu.Items.Add("打开开服面板", null, delegate { Post(RestoreFromTray); });
      menu.Items.Add("打开赛事网页", null, delegate { Post(() => { if (!string.IsNullOrEmpty(localUrl)) OpenShellPath(localUrl); }); });
      menu.Items.Add("立即热备份", null, delegate { Post(TriggerBackup); });
      menu.Items.Add(new System.Windows.Forms.ToolStripSeparator());
      menu.Items.Add("停止并退出程序", null, delegate { Post(RequestFullExit); });
      trayIcon = new System.Windows.Forms.NotifyIcon {
        Icon = sysIcon,
        Text = TitleText,
        Visible = true,
        ContextMenuStrip = menu
      };
      trayIcon.DoubleClick += delegate { Post(RestoreFromTray); };
    } catch { }
  }

  void RestoreFromTray() {
    Show();
    if (WindowState == WindowState.Minimized) WindowState = WindowState.Normal;
    Activate();
  }

  void RequestFullExit() {
    RestoreFromTray();
    forceExit = true;
    Close();
  }

  void DisposeTray() {
    try {
      if (trayIcon != null) {
        trayIcon.Visible = false;
        trayIcon.Dispose();
        trayIcon = null;
      }
    } catch { }
  }

  void OnPanelClosing(object sender, System.ComponentModel.CancelEventArgs e) {
    if (restoring) { e.Cancel = true; return; }
    if (!forceExit && child != null && !stopping && trayToggle.IsChecked == true && trayIcon != null) {
      e.Cancel = true;
      Hide();
      if (!trayTipShown) {
        trayTipShown = true;
        try {
          trayIcon.ShowBalloonTip(3000, TitleText, "赛事服务仍在后台运行，双击右下角托盘图标可随时恢复窗口。", System.Windows.Forms.ToolTipIcon.Info);
        } catch { }
      }
      return;
    }
    if (child == null) return;
    if (!stopping && !ConfirmStop()) {
      forceExit = false;
      e.Cancel = true;
      return;
    }
    stopping = true;
    Send("stop");
    if (!child.WaitForExit(6000)) {
      forceExit = false;
      e.Cancel = true;
      ShowToast("正在保存数据库，请稍候片刻再关闭", true);
    }
  }

  [STAThread]
  public static void Main() {
    try {
      Directory.CreateDirectory(Data);
      using (var guard = new FileStream(System.IO.Path.Combine(Root, "running.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None)) {
        var app = new Application { ShutdownMode = ShutdownMode.OnMainWindowClose };
        app.Run(new ServerPanel());
      }
    } catch (IOException ex) {
      MessageBox.Show("「火影社赛事服务端」似乎已在运行中（可检查桌面右下角系统托盘图标）。\n\n详情：" + ex.Message, TitleText, MessageBoxButton.OK, MessageBoxImage.Information);
    } catch (Exception ex) {
      MessageBox.Show("启动开服面板失败：\n" + ex.Message, TitleText, MessageBoxButton.OK, MessageBoxImage.Error);
    }
  }
}
