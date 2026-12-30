using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Windows.Forms;

internal sealed class ServerPanel : Form {
  static readonly string AppDir = AppDomain.CurrentDomain.BaseDirectory;
  static readonly string Root = Path.GetFullPath(Path.Combine(AppDir, ".."));
  static readonly string Data = Path.Combine(Root, "data");
  static readonly string Config = Path.Combine(Data, "panel.txt");
  static readonly Color Ink = Color.FromArgb(26,40,62);
  static readonly Color Muted = Color.FromArgb(87,103,126);
  static readonly Color Blue = Color.FromArgb(38,94,201);
  static readonly Color Soft = Color.FromArgb(231,239,254);
  readonly ComboBox network = new ComboBox();
  readonly CheckBox locked = new CheckBox(), openBrowser = new CheckBox();
  readonly PictureBox qr = new PictureBox();
  readonly Label status, address, code, notice, qrNote, local;
  readonly Button launch, copyUrl, copyCode, open, backup;
  readonly ToolTip help = new ToolTip();
  readonly List<string> hosts = new List<string>();
  Process child;
  string endpoint, localUrl;
  bool stopping;
  readonly object logSync = new object();
  Label TextAt(string text,int x,int y,int width,int height,float size,Color color,bool bold=false) {
    Label l = new Label {Text=text, Bounds=new Rectangle(x,y,width,height), AutoEllipsis=true, UseMnemonic=false,
        ForeColor=color, BackColor=Color.Transparent, TextAlign=ContentAlignment.MiddleLeft,
        Font=new Font("Microsoft YaHei UI",size,bold?FontStyle.Bold:FontStyle.Regular)};
    Controls.Add(l);return l;
  }
  Button ActionButton(string text,int x,int y,int w,int h,EventHandler call,bool primary=false) {
    Button b = new Button {Text=text, Bounds=new Rectangle(x,y,w,h),FlatStyle=FlatStyle.Flat,
       BackColor=primary?Blue:Soft,ForeColor=primary?Color.White:Blue,Cursor=Cursors.Hand,
       Font=new Font("Microsoft YaHei UI",10,FontStyle.Bold)};
    b.FlatAppearance.BorderSize=0;b.Click+=call;Controls.Add(b);return b;
  }
  void Info(string s){ notice.Text=s;help.SetToolTip(notice,s); }
  void CopyText(string s) {
    try {Clipboard.SetText(s);Info("已复制到剪贴板");}
    catch {Info("剪贴板被占用，请稍后重试");}
  }
  void ShowPath(string s){
    try {Process.Start(new ProcessStartInfo(s){UseShellExecute=true});}catch(Exception e){Info(e.Message);}
  }
  void Log(string s) {
    lock(logSync) {try{File.AppendAllText(Path.Combine(Data,"server.log"),DateTime.Now.ToString("s")+"  "+s+Environment.NewLine);}catch{}}
  }
  void Post(Action fn){try {if(!IsDisposed && IsHandleCreated)BeginInvoke(fn);}catch(InvalidOperationException){}}
  public ServerPanel() {
    SuspendLayout();
    AutoScaleDimensions=new SizeF(96,96);AutoScaleMode=AutoScaleMode.Dpi;
    Text="火影社赛事服务端";Font=new Font("Microsoft YaHei UI",10);
    Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
    BackColor=Color.White;ForeColor=Ink;FormBorderStyle=FormBorderStyle.FixedSingle;
    MaximizeBox=false;StartPosition=FormStartPosition.CenterScreen;ClientSize=new Size(660,462);
    var logo=new PictureBox{Image=Icon.ToBitmap(),Bounds=new Rectangle(28,24,42,42),SizeMode=PictureBoxSizeMode.Zoom};
    Controls.Add(logo);
    TextAt("火影社赛事服务端",82,16,336,38,17,Ink,true);
    local=TextAt("准备启动",84,51,334,24,9,Muted);
    status=TextAt("已停止",465,24,166,38,11,Muted,true);
    status.TextAlign=ContentAlignment.MiddleRight;
    TextAt("访问网络",28,94,93,32,10,Muted);
    network.SetBounds(119,95,281,34); network.DropDownStyle=ComboBoxStyle.DropDownList;
    network.DropDownWidth=390; Controls.Add(network);
    locked.Text="注册需邀请码";locked.SetBounds(26,135,163,30);locked.Checked=true;Controls.Add(locked);
    openBrowser.Text="启动后打开网页";openBrowser.SetBounds(191,135,212,30);openBrowser.Checked=true;Controls.Add(openBrowser);
    TextAt("比赛网址",28,184,117,26,10,Muted);
    address=TextAt("—",25,208,379,37,14,Ink,true);
    TextAt("注册邀请码",28,261,130,25,10,Muted);
    code=TextAt("—",25,285,234,37,16,Ink,true);
    copyCode=ActionButton("复制邀请码",268,283,132,39,delegate{CopyText(code.Text);});
    qr.Bounds=new Rectangle(435,100,194,194);qr.BackColor=Color.White;qr.SizeMode=PictureBoxSizeMode.CenterImage;Controls.Add(qr);
    qrNote=TextAt("",414,294,235,31,10,Muted);
    qrNote.TextAlign=ContentAlignment.MiddleCenter;
    launch=ActionButton("启动服务",28,346,132,46,delegate{if(child==null) StartServer(); else StopServer();},true);
    open=ActionButton("打开赛事",170,346,123,46,delegate{ShowPath(localUrl);});
    copyUrl=ActionButton("复制网址",303,346,101,46,delegate{CopyText(endpoint);});
    backup=ActionButton("立即备份",414,346,103,46,delegate{if(child!=null){backup.Enabled=false;Send("backup");}});
    ActionButton("数据目录",527,346,104,46,delegate{ShowPath(Data);});
    notice=TextAt("",27,406,607,35,9,Muted);notice.ForeColor=Muted;
    help.SetToolTip(network,"停止服务后可以更换网卡");
    help.SetToolTip(locked,"用于注册新账号，与加入比赛的选手码和裁判码分开");
    Networks();
    string[] saved=File.Exists(Config)?File.ReadAllLines(Config):new string[0];
    if(saved.Length==3) {
      int index=hosts.IndexOf(saved[0]); if(index>=0)network.SelectedIndex=index;
      locked.Checked=saved[1]!="open";openBrowser.Checked=saved[2]!="no";
    }
    Shown+=delegate{StartServer();};
    FormClosing+=ClosingPanel;
    SetState(false); ResumeLayout(true);
  }
  void Networks(){
    try{
      foreach(var n in NetworkInterface.GetAllNetworkInterfaces()
        .Where(x=>x.OperationalStatus==OperationalStatus.Up && x.NetworkInterfaceType!=NetworkInterfaceType.Loopback)
        .OrderByDescending(x=>x.GetIPProperties().GatewayAddresses.Any(a=>a.Address.AddressFamily==AddressFamily.InterNetwork))) {
         foreach(var u in n.GetIPProperties().UnicastAddresses) {
           byte[] b=u.Address.GetAddressBytes();string ip=u.Address.ToString();
           if(b.Length!=4 || hosts.Contains(ip) || !(b[0]==10 || (b[0]==192 && b[1]==168) || (b[0]==172 && b[1]>=16 && b[1]<=31))) continue;
           hosts.Add(ip); network.Items.Add(ip+"   "+n.Name);
         }
      }
    }catch(Exception e){Log(e.Message);}
    hosts.Add("127.0.0.1");network.Items.Add("仅本机");network.SelectedIndex=0;
  }
  void SetState(bool ready){
    network.Enabled=locked.Enabled=openBrowser.Enabled=child==null;
    copyUrl.Enabled=open.Enabled=backup.Enabled=ready;
    copyCode.Enabled=ready && locked.Checked;
    launch.Enabled=ready || child==null;
    launch.Text=ready?"停止服务":child==null?"启动服务":"启动中…";
    status.Text=ready?"●  正在运行":child==null?"●  已停止":"●  正在启动";
    status.ForeColor=ready?Color.FromArgb(14,126,86):Muted;
    if(!ready){
      address.Text=code.Text="—";qrNote.Text="";
      local.Text=child==null?"服务已关闭":"正在检查服务";
      if(qr.Image!=null){var old=qr.Image;qr.Image=null;old.Dispose();}
    }
  }
  void StartServer(){
    if(child!=null)return;
    string host=hosts[network.SelectedIndex];stopping=false;
    try{
      File.WriteAllLines(Config,new[]{host,locked.Checked?"code":"open",openBrowser.Checked?"yes":"no"});
      ProcessStartInfo psi=new ProcessStartInfo(Path.Combine(AppDir,"runtime","node.exe"),
        "--disable-warning=ExperimentalWarning server/panel-server.mjs "+host+" "+(locked.Checked?"code":"open"));
      psi.WorkingDirectory=AppDir;psi.UseShellExecute=false;psi.CreateNoWindow=true;
      psi.RedirectStandardInput=psi.RedirectStandardOutput=psi.RedirectStandardError=true;
      psi.StandardOutputEncoding=psi.StandardErrorEncoding=Encoding.UTF8;
      foreach(string key in new[]{"NODE_OPTIONS","NODE_PATH","TRUST_PROXY","ALLOWED_ORIGINS","PUBLIC_REGISTRATION_CODE"})psi.EnvironmentVariables.Remove(key);
      psi.EnvironmentVariables["NODE_ENV"]="production";psi.EnvironmentVariables["HYS_DATA"]=Data;
      var proc=new Process { StartInfo=psi, EnableRaisingEvents=true };
      proc.OutputDataReceived+=(s,e)=>{if(e.Data!=null)Post(()=>{if(child==proc&&!stopping)Received(e.Data,host);});};
      proc.ErrorDataReceived+=(s,e)=>{if(e.Data!=null)Log(e.Data);};
      proc.Exited+=(s,e)=>Post(()=>{
        if(proc!=child)return;
        child=null;proc.Dispose();SetState(false);
        Info(stopping?"已停止，数据已保留":"启动失败或服务意外退出。请检查网络，或查看数据目录中的 server.log");
      });
      child=proc;SetState(false);Info("");
      proc.Start();proc.BeginOutputReadLine();proc.BeginErrorReadLine();
    }catch(Exception e){ Log(e.ToString()); if(child!=null)child.Dispose();child=null;SetState(false);Info(e.Message); }
  }
  void Received(string message,string host){
    string[] parts=message.Split('\t');
    if(parts[0]=="READY"&&parts.Length==4){
      localUrl="http://127.0.0.1:"+parts[1]+"/"; endpoint="http://"+host+":"+parts[1]+"/";
      local.Text="本机   "+localUrl;address.Text=endpoint;code.Text=locked.Checked?parts[2]:"开放注册";
      if(host!="127.0.0.1"){
        using(var ms=new MemoryStream(Convert.FromBase64String(parts[3])))
        using(var img=Image.FromStream(ms)){qr.Image=new Bitmap(img);}
        qrNote.Text="同一局域网扫码进入";
      }else qrNote.Text="仅本机访问";
      SetState(true);
      Info("比赛中请保留此窗口，可以最小化。");
      if(openBrowser.Checked) ShowPath(localUrl);
    }else if(parts[0]=="BACKUP"){backup.Enabled=true;Info("已备份到数据目录的 backups 文件夹    "+parts[1]);}
    else if(parts[0]=="ERROR"){backup.Enabled=true;Info(parts[1]);}
    else Log(message);
  }
  void Send(string msg){try{child.StandardInput.WriteLine(msg);child.StandardInput.Flush();}catch(Exception e){Log(e.Message);}}
  bool ConfirmStop(){
    return MessageBox.Show(this,"停止后，已连接的选手将暂时无法操作。比赛进度会保留。","停止赛事服务？",MessageBoxButtons.OKCancel,MessageBoxIcon.Question)==DialogResult.OK;
  }
  void StopServer(){
    if(child==null||stopping||!ConfirmStop())return;
    stopping=true;SetState(false);launch.Text="停止中…";status.Text="●  正在停止";Send("stop");
  }
  void ClosingPanel(object sender,FormClosingEventArgs e){
    if(child==null)return;
    if(!stopping && e.CloseReason==CloseReason.UserClosing && !ConfirmStop()){e.Cancel=true;return;}
    stopping=true;Send("stop");
    if(!child.WaitForExit(6000) && e.CloseReason==CloseReason.UserClosing){
       e.Cancel=true;Info("正在保存数据，请稍候。");
    }
  }
  [STAThread]
  public static void Main(){
    Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
    try{
      Directory.CreateDirectory(Data);
      using(var guard=new FileStream(Path.Combine(Root,"running.lock"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None)){
        Application.Run(new ServerPanel());
      }
    }catch(IOException ex){MessageBox.Show("请确认开服窗口是否已在运行。\n"+ex.Message,"火影社赛事服务端");}
    catch(Exception ex){MessageBox.Show(ex.Message,"火影社赛事服务端");}
  }
}
