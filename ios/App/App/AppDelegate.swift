import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Override point for customization after application launch.
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}

@objc(GameBridgeViewController)
class GameBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(GameControlPlugin())
    }
}

@objc(GameControlPlugin)
public class GameControlPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "GameControlPlugin"
    public let jsName = "GameControl"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "configure", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setClipboard", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readClipboard", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openGame", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openAccessibilitySettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startController", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopController", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "captureInvitation", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startMatch", returnType: CAPPluginReturnPromise)
    ]
    private let settingsKey = "huoyingshe.game-launch"

    @objc func getStatus(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let config = UserDefaults.standard.dictionary(forKey: self.settingsKey) ?? [:]
            call.resolve([
                "platform": "ios", "accessibilityEnabled": false, "serviceConnected": false,
                "configured": config["launchUrlVerified"] as? Bool == true, "config": config,
                "controller": ["running": false, "supported": false],
                "display": ["width": UIScreen.main.nativeBounds.width, "height": UIScreen.main.nativeBounds.height]
            ])
        }
    }
    @objc func configure(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let raw = call.getString("launchUrl") ?? ""
            let verified = call.getBool("launchUrlVerified") ?? false
            if !raw.isEmpty && self.validLaunchURL(raw) == nil {
                call.reject("请填写已验证的游戏 URL Scheme 或 HTTPS Universal Link")
                return
            }
            UserDefaults.standard.set(["launchUrl": raw, "launchUrlVerified": verified && !raw.isEmpty], forKey: self.settingsKey)
            call.resolve()
        }
    }
    private func requireForeground(_ call: CAPPluginCall) -> Bool {
        guard UIApplication.shared.applicationState == .active else {
            call.reject("请返回启动器前台后重试")
            return false
        }
        return true
    }
    @objc func setClipboard(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.requireForeground(call) else { return }
            guard let text = call.getString("text"), !text.isEmpty, text.count <= 8192 else {
                call.reject("邀请码为空或过长"); return
            }
            UIPasteboard.general.setItems([["public.utf8-plain-text": text]], options: [.localOnly: true])
            call.resolve()
        }
    }
    @objc func readClipboard(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.requireForeground(call) else { return }
            // iOS may display its paste permission prompt. The app does not bypass it.
            call.resolve(["text": UIPasteboard.general.string ?? ""])
        }
    }
    private func validLaunchURL(_ raw: String) -> URL? {
        guard let url = URL(string: raw), let scheme = url.scheme?.lowercased(), url.user == nil, url.password == nil else { return nil }
        if ["http", "file", "data", "javascript", "about", "tel", "sms", "mailto", "prefs", "app-settings"].contains(scheme) { return nil }
        if scheme == "https" && url.host == nil { return nil }
        return url
    }
    @objc func openGame(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.requireForeground(call) else { return }
            let config = UserDefaults.standard.dictionary(forKey: self.settingsKey) ?? [:]
            let saved = config["launchUrl"] as? String ?? ""
            let requested = call.getString("url") ?? saved
            guard config["launchUrlVerified"] as? Bool == true, requested == saved, let url = self.validLaunchURL(saved) else {
                call.resolve(["opened": false, "manualRequired": true, "reason": "尚未配置已验证的游戏唤起入口，请手动打开游戏"])
                return
            }
            let options: [UIApplication.OpenExternalURLOptionsKey: Any] = url.scheme?.lowercased() == "https" ? [.universalLinksOnly: true] : [:]
            UIApplication.shared.open(url, options: options) { opened in
                call.resolve(["opened": opened, "manualRequired": !opened, "reason": opened ? "" : "未能唤起游戏，请手动打开"])
            }
        }
    }
    @objc func openAccessibilitySettings(_ call: CAPPluginCall) { call.reject("iOS 不支持本应用的跨应用游戏控制，请使用安卓房主设备") }
    @objc func startController(_ call: CAPPluginCall) { call.reject("游戏房主自动控制仅支持安卓；iOS 可作为选手或裁判使用") }
    @objc func stopController(_ call: CAPPluginCall) { call.resolve() }
    @objc func cancel(_ call: CAPPluginCall) { call.resolve() }
    @objc func captureInvitation(_ call: CAPPluginCall) { call.reject("iOS 不支持自动取码，请使用安卓房主设备") }
    @objc func startMatch(_ call: CAPPluginCall) { call.reject("请通过裁判端向安卓房主设备授权开赛") }
}
