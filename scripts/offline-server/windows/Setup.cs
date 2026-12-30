using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed class Setup : Form {
  static readonly string Root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"HuoyingsheTournamentServer");
  static readonly string AppFolder=Path.Combine(Root,"app");
  static readonly string Manager=Path.Combine(AppFolder,"HysServer.exe");
  const string Title="火影社赛事服务端";
  Label status;
  Button start,remove;
  CheckBox link;
  bool working;
  static bool Managed(string path){
    return File.Exists(Path.Combine(path,"hys-package.txt")) && File.ReadAllText(Path.Combine(path,"hys-package.txt")).Trim()=="hys-server-windows-x64-v1";
  }
  static void Extract(string dest){
    if(Directory.Exists(dest)||File.Exists(dest))throw new IOException("目标已存在，请指定新目录。");
    var asm=Assembly.GetExecutingAssembly();
    using(Stream zip=asm.GetManifestResourceStream("package.zip")){
      using(var digest=SHA256.Create()) {
        string hash=BitConverter.ToString(digest.ComputeHash(zip)).Replace("-","").ToLowerInvariant();
        using(var reader=new StreamReader(asm.GetManifestResourceStream("package.sha256"))){
          if(!String.Equals(hash,reader.ReadToEnd().Trim(),StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("文件不完整，请重新获取安装包。");
        }
      }
      zip.Position=0;
      using(var archive=new ZipArchive(zip,ZipArchiveMode.Read))archive.ExtractToDirectory(dest);
    }
    if(!Managed(dest)||!File.Exists(Path.Combine(dest,"HysServer.exe"))||!File.Exists(Path.Combine(dest,"runtime","node.exe")))
      throw new InvalidDataException("未能完整解压服务端。");
  }
  static void Shortcut(string file){
    Type type=Type.GetTypeFromProgID("WScript.Shell");
    dynamic shell=Activator.CreateInstance(type);
    dynamic item=shell.CreateShortcut(file);
    item.TargetPath=Manager;item.WorkingDirectory=AppFolder;item.Description=Title;item.IconLocation=Manager+",0";item.Save();
  }
  static string LinkPath(Environment.SpecialFolder folder){return Path.Combine(Environment.GetFolderPath(folder),Title+".lnk");}
  static void RemoveShortcut(string file){
    if(!File.Exists(file))return;
    dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
    dynamic item=shell.CreateShortcut(file);
    if(String.Equals((string)item.TargetPath,Manager,StringComparison.OrdinalIgnoreCase))File.Delete(file);
  }
  static void Deploy(bool uninstall){
    Directory.CreateDirectory(Root);
    using(var guard=new FileStream(Path.Combine(Root,"running.lock"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None)){
      bool old=Directory.Exists(AppFolder);
      if(old && (!Managed(AppFolder)||(File.GetAttributes(AppFolder)&FileAttributes.ReparsePoint)!=0))
        throw new IOException("安装位置已有其他文件，已保留原目录。");
      if(uninstall){
        if(old)Directory.Delete(AppFolder,true);
        return;
      }
      string temp=Path.Combine(Root,"incoming-"+Guid.NewGuid().ToString("N"));
      string prior=Path.Combine(Root,"previous-"+Guid.NewGuid().ToString("N"));
      try{
        Extract(temp);
        if(old)Directory.Move(AppFolder,prior);
        try{Directory.Move(temp,AppFolder);}
        catch{if(old)Directory.Move(prior,AppFolder);throw;}
        if(old && Managed(prior))Directory.Delete(prior,true);
      }finally{if(Directory.Exists(temp))Directory.Delete(temp,true);}
    }
  }
  Label TextAt(string s,int x,int y,int w,int h,float size,bool bold){
    var l=new Label{Text=s,Bounds=new Rectangle(x,y,w,h),UseMnemonic=false,ForeColor=bold?Color.FromArgb(24,41,67):Color.FromArgb(79,98,125),
      Font=new Font("Microsoft YaHei UI",size,bold?FontStyle.Bold:FontStyle.Regular), TextAlign=ContentAlignment.MiddleLeft};
    Controls.Add(l);return l;
  }
  public Setup(){
    SuspendLayout();
    AutoScaleDimensions=new SizeF(96,96);AutoScaleMode=AutoScaleMode.Dpi;
    Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);Text=Title+" · 安装";
    Font=new Font("Microsoft YaHei UI",10);BackColor=Color.White;StartPosition=FormStartPosition.CenterScreen;
    MaximizeBox=false;FormBorderStyle=FormBorderStyle.FixedDialog;ClientSize=new Size(534,322);
    Controls.Add(new PictureBox{Image=Icon.ToBitmap(),Bounds=new Rectangle(28,29,48,48),SizeMode=PictureBoxSizeMode.Zoom});
    TextAt(Title,94,19,407,40,17,true);TextAt("Windows x64    /    离线安装",95,55,398,25,10,false);
    bool old=File.Exists(Manager);
    TextAt(old?"更新程序，保留账号、赛事和备份":"在这台电脑上开服，手机扫码参赛",28,102,482,31,12,true);
    TextAt("内含赛事网页、数据库、BP 素材和运行环境。",28,136,480,29,10,false);
    link=new CheckBox{Text="创建桌面快捷方式",Checked=true,Bounds=new Rectangle(30,176,323,27)}; Controls.Add(link);
    status=TextAt("为当前用户安装，无需管理员权限。",28,207,490,34,9,false);
    start=new Button{Text=old?"更新并启动":"安装并启动",FlatStyle=FlatStyle.Flat,Bounds=new Rectangle(324,252,179,46),
      ForeColor=Color.White,BackColor=Color.FromArgb(38,94,201),Cursor=Cursors.Hand,Font=new Font("Microsoft YaHei UI",11,FontStyle.Bold)};
    start.FlatAppearance.BorderSize=0;start.Click+=delegate{Run(false);};Controls.Add(start);
    remove=new Button{Text="移除程序",FlatStyle=FlatStyle.Flat,Bounds=new Rectangle(27,252,121,46),Visible=old,ForeColor=Color.FromArgb(87,103,126)};
    remove.FlatAppearance.BorderSize=0;remove.Click+=delegate{if(MessageBox.Show("仅移除服务端程序和快捷方式，保留赛事、账号和备份。确定继续？",Title,MessageBoxButtons.OKCancel)==DialogResult.OK)Run(true);};Controls.Add(remove);
    FormClosing+=(s,e)=>{if(working)e.Cancel=true;};
    ResumeLayout(true);
  }
  async void Run(bool uninstall){
    working=true;start.Enabled=remove.Enabled=link.Enabled=false;
    status.Text=uninstall?"正在移除程序…":"正在校验并安装…";
    try{
      await Task.Run(()=>Deploy(uninstall));
      try{
        string desktop=LinkPath(Environment.SpecialFolder.DesktopDirectory);
        string programs=LinkPath(Environment.SpecialFolder.Programs);
        if(uninstall){RemoveShortcut(desktop);RemoveShortcut(programs);}
        else {Shortcut(programs);if(link.Checked)Shortcut(desktop);}
      }catch{MessageBox.Show("无法更新快捷方式，程序位置为\n"+Manager,Title);}
      if(!uninstall)Process.Start(new ProcessStartInfo(Manager){WorkingDirectory=AppFolder,UseShellExecute=false});
      working=false;Close();
    }catch(Exception ex){
      working=false;start.Enabled=remove.Enabled=link.Enabled=true;
      status.Text="请先退出正在使用的开服窗口，再重试。"; MessageBox.Show(ex.Message,Title);
    }
  }
  [STAThread]public static int Main(string[] args){
    if(args.Length==2&&args[0]=="--extract"){
      try{Extract(Path.GetFullPath(args[1]));return 0;}catch(Exception e){Console.Error.WriteLine(e.Message);return 1;}
    }
    Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
    Application.Run(new Setup());return 0;
  }
}
