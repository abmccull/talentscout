import Foundation
import UIKit
import GameKit
import Capacitor

/// Native iOS bridge for TalentScout:
/// - Exposes safe-area insets for Dynamic Island / notch / home indicator
/// - Wraps autosave flushes inside `UIApplication.beginBackgroundTask`
/// - Bridges Game Center authentication & achievements via Apple GameKit
/// - Stores atomic save snapshots in iCloud Ubiquitous Container (falling back
///   to iCloud-backed Application Support storage when iCloud is disabled)
@objc(TalentScoutNativePlugin)
public class TalentScoutNativePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "TalentScoutNativePlugin"
    public let jsName = "TalentScoutNative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getSafeAreaInsets", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "beginBackgroundFlush", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "endBackgroundFlush", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "authenticatePlatformPlayer", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "unlockPlatformAchievement", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "writePlatformCloudSave", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readPlatformCloudSave", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deletePlatformCloudSave", returnType: CAPPluginReturnPromise)
    ]

    private var backgroundTasks: [String: UIBackgroundTaskIdentifier] = [:]
    private let lock = NSLock()

    @objc func getSafeAreaInsets(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let insets = self.bridge?.viewController?.view.safeAreaInsets ?? .zero
            call.resolve([
                "top": Int(insets.top.rounded()),
                "bottom": Int(insets.bottom.rounded()),
                "left": Int(insets.left.rounded()),
                "right": Int(insets.right.rounded())
            ])
        }
    }

    @objc func beginBackgroundFlush(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let key = UUID().uuidString
            var taskId: UIBackgroundTaskIdentifier = .invalid
            taskId = UIApplication.shared.beginBackgroundTask(withName: "TalentScoutAutosaveFlush") { [weak self] in
                guard let self else { return }
                self.finishBackgroundTask(forKey: key)
            }
            if taskId == .invalid {
                call.resolve(["taskId": NSNull()])
                return
            }
            self.lock.lock()
            self.backgroundTasks[key] = taskId
            self.lock.unlock()
            call.resolve(["taskId": key])
        }
    }

    @objc func endBackgroundFlush(_ call: CAPPluginCall) {
        let key = call.getString("taskId")
        DispatchQueue.main.async {
            if let key {
                self.finishBackgroundTask(forKey: key)
            }
            call.resolve()
        }
    }

    private func finishBackgroundTask(forKey key: String) {
        lock.lock()
        let id = backgroundTasks.removeValue(forKey: key)
        lock.unlock()
        if let id, id != .invalid {
            UIApplication.shared.endBackgroundTask(id)
        }
    }

    @objc func authenticatePlatformPlayer(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let player = GKLocalPlayer.local
            if player.isAuthenticated {
                call.resolve([
                    "available": true,
                    "authenticated": true,
                    "playerName": player.displayName,
                    "playerId": player.teamPlayerID
                ])
                return
            }

            var resolved = false
            player.authenticateHandler = { [weak self] authViewController, _ in
                if let authViewController {
                    self?.bridge?.viewController?.present(authViewController, animated: true)
                    return
                }
                guard !resolved else { return }
                resolved = true
                if player.isAuthenticated {
                    call.resolve([
                        "available": true,
                        "authenticated": true,
                        "playerName": player.displayName,
                        "playerId": player.teamPlayerID
                    ])
                } else {
                    call.resolve([
                        "available": true,
                        "authenticated": false,
                        "playerName": NSNull(),
                        "playerId": NSNull()
                    ])
                }
            }
        }
    }

    @objc func unlockPlatformAchievement(_ call: CAPPluginCall) {
        guard let achievementId = call.getString("achievementId")?.trimmingCharacters(in: .whitespacesAndNewlines),
              !achievementId.isEmpty else {
            call.resolve(["ok": false])
            return
        }
        guard GKLocalPlayer.local.isAuthenticated else {
            call.resolve(["ok": false])
            return
        }
        let achievement = GKAchievement(identifier: achievementId)
        achievement.percentComplete = 100.0
        achievement.showsCompletionBanner = true
        GKAchievement.report([achievement]) { error in
            call.resolve(["ok": error == nil])
        }
    }

    @objc func writePlatformCloudSave(_ call: CAPPluginCall) {
        guard let slotKey = sanitizeSlotKey(call.getString("slotKey")),
              let data = call.getString("data") else {
            call.resolve(["ok": false])
            return
        }
        DispatchQueue.global(qos: .utility).async {
            guard let dir = self.resolveCloudSavesDirectory() else {
                call.resolve(["ok": false])
                return
            }
            let target = dir.appendingPathComponent("\(slotKey).tsave")
            do {
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                try data.write(to: target, atomically: true, encoding: .utf8)
                call.resolve(["ok": true])
            } catch {
                call.resolve(["ok": false])
            }
        }
    }

    @objc func readPlatformCloudSave(_ call: CAPPluginCall) {
        guard let slotKey = sanitizeSlotKey(call.getString("slotKey")) else {
            call.resolve(["data": NSNull(), "modifiedAt": NSNull()])
            return
        }
        DispatchQueue.global(qos: .utility).async {
            guard let dir = self.resolveCloudSavesDirectory() else {
                call.resolve(["data": NSNull(), "modifiedAt": NSNull()])
                return
            }
            let target = dir.appendingPathComponent("\(slotKey).tsave")
            guard FileManager.default.fileExists(atPath: target.path) else {
                call.resolve(["data": NSNull(), "modifiedAt": NSNull()])
                return
            }
            do {
                let text = try String(contentsOf: target, encoding: .utf8)
                let attrs = try FileManager.default.attributesOfItem(atPath: target.path)
                let modified = (attrs[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0
                call.resolve([
                    "data": text,
                    "modifiedAt": Int64(modified * 1000.0)
                ])
            } catch {
                call.resolve(["data": NSNull(), "modifiedAt": NSNull()])
            }
        }
    }

    @objc func deletePlatformCloudSave(_ call: CAPPluginCall) {
        guard let slotKey = sanitizeSlotKey(call.getString("slotKey")) else {
            call.resolve(["ok": false])
            return
        }
        DispatchQueue.global(qos: .utility).async {
            guard let dir = self.resolveCloudSavesDirectory() else {
                call.resolve(["ok": false])
                return
            }
            let target = dir.appendingPathComponent("\(slotKey).tsave")
            if !FileManager.default.fileExists(atPath: target.path) {
                call.resolve(["ok": true])
                return
            }
            do {
                try FileManager.default.removeItem(at: target)
                call.resolve(["ok": true])
            } catch {
                call.resolve(["ok": false])
            }
        }
    }

    private func resolveCloudSavesDirectory() -> URL? {
        if let icloudRoot = FileManager.default.url(forUbiquityContainerIdentifier: nil) {
            return icloudRoot
                .appendingPathComponent("Documents", isDirectory: true)
                .appendingPathComponent("TalentScoutSaves", isDirectory: true)
        }
        if let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first {
            return appSupport.appendingPathComponent("TalentScoutSaves", isDirectory: true)
        }
        return nil
    }

    private func sanitizeSlotKey(_ raw: String?) -> String? {
        guard let trimmed = raw?.trimmingCharacters(in: .whitespacesAndNewlines),
              !trimmed.isEmpty,
              trimmed.count <= 48,
              trimmed.range(of: "^[a-zA-Z0-9_-]+$", options: .regularExpression) != nil else {
            return nil
        }
        return trimmed
    }
}

public class TalentScoutBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(TalentScoutNativePlugin())
    }
}
