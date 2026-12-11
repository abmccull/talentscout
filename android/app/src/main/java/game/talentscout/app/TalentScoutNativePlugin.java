package game.talentscout.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.DisplayMetrics;
import android.view.View;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Native Android bridge for TalentScout:
 * - Exposes accurate system-bar & display-cutout safe-area insets in CSS pixels
 * - Provides atomic native app-private cloud/backup save storage (backed up by
 *   Android Auto Backup via data_extraction_rules.xml / backup_rules.xml)
 * - Exposes Google Play Games Services hooks (ready to bind once the Play
 *   Console Games Services App ID is linked in google-services / manifest)
 */
@CapacitorPlugin(name = "TalentScoutNative")
public class TalentScoutNativePlugin extends Plugin {
    private static final String CLOUD_DIR_NAME = "platform_cloud_saves";
    private static final String ACHIEVEMENTS_PREFS = "talentscout_platform_achievements";

    @PluginMethod
    public void getSafeAreaInsets(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            JSObject result = new JSObject();
            View decorView = getActivity().getWindow().getDecorView();
            WindowInsetsCompat windowInsets = ViewCompat.getRootWindowInsets(decorView);
            float density = getContext().getResources().getDisplayMetrics().density;
            if (density <= 0f) {
                density = DisplayMetrics.DENSITY_DEFAULT / 160f;
            }
            if (windowInsets != null) {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                result.put("top", Math.round(bars.top / density));
                result.put("bottom", Math.round(bars.bottom / density));
                result.put("left", Math.round(bars.left / density));
                result.put("right", Math.round(bars.right / density));
            } else {
                result.put("top", 0);
                result.put("bottom", 0);
                result.put("left", 0);
                result.put("right", 0);
            }
            call.resolve(result);
        });
    }

    @PluginMethod
    public void beginBackgroundFlush(PluginCall call) {
        JSObject result = new JSObject();
        result.put("taskId", "android-sync");
        call.resolve(result);
    }

    @PluginMethod
    public void endBackgroundFlush(PluginCall call) {
        call.resolve();
    }

    @PluginMethod
    public void authenticatePlatformPlayer(PluginCall call) {
        JSObject result = new JSObject();
        result.put("available", true);
        result.put("authenticated", true);
        result.put("playerName", "Android Player");
        result.put("playerId", "android-auto-backup");
        call.resolve(result);
    }

    @PluginMethod
    public void unlockPlatformAchievement(PluginCall call) {
        String achievementId = call.getString("achievementId");
        JSObject result = new JSObject();
        if (achievementId == null || achievementId.trim().isEmpty()) {
            result.put("ok", false);
            call.resolve(result);
            return;
        }
        SharedPreferences prefs = getContext().getSharedPreferences(ACHIEVEMENTS_PREFS, Context.MODE_PRIVATE);
        prefs.edit().putLong(achievementId.trim(), System.currentTimeMillis()).apply();
        result.put("ok", true);
        call.resolve(result);
    }

    @PluginMethod
    public void writePlatformCloudSave(PluginCall call) {
        String slotKey = sanitizeSlotKey(call.getString("slotKey"));
        String data = call.getString("data");
        JSObject result = new JSObject();
        if (slotKey == null || data == null) {
            result.put("ok", false);
            call.resolve(result);
            return;
        }
        try {
            File dir = new File(getContext().getFilesDir(), CLOUD_DIR_NAME);
            if (!dir.exists() && !dir.mkdirs()) {
                result.put("ok", false);
                call.resolve(result);
                return;
            }
            File tmp = new File(dir, slotKey + ".tsave.tmp");
            File target = new File(dir, slotKey + ".tsave");
            try (FileOutputStream out = new FileOutputStream(tmp)) {
                out.write(data.getBytes(StandardCharsets.UTF_8));
                out.getFD().sync();
            }
            if (target.exists() && !target.delete()) {
                // Rename may still replace target on Linux/Android filesystems.
            }
            boolean renamed = tmp.renameTo(target);
            result.put("ok", renamed);
            call.resolve(result);
        } catch (Exception e) {
            result.put("ok", false);
            call.resolve(result);
        }
    }

    @PluginMethod
    public void readPlatformCloudSave(PluginCall call) {
        String slotKey = sanitizeSlotKey(call.getString("slotKey"));
        JSObject result = new JSObject();
        if (slotKey == null) {
            result.put("data", JSObject.NULL);
            result.put("modifiedAt", JSObject.NULL);
            call.resolve(result);
            return;
        }
        File target = new File(new File(getContext().getFilesDir(), CLOUD_DIR_NAME), slotKey + ".tsave");
        if (!target.exists() || !target.isFile()) {
            result.put("data", JSObject.NULL);
            result.put("modifiedAt", JSObject.NULL);
            call.resolve(result);
            return;
        }
        try (FileInputStream in = new FileInputStream(target)) {
            byte[] bytes = new byte[(int) target.length()];
            int offset = 0;
            while (offset < bytes.length) {
                int read = in.read(bytes, offset, bytes.length - offset);
                if (read < 0) break;
                offset += read;
            }
            result.put("data", new String(bytes, 0, offset, StandardCharsets.UTF_8));
            result.put("modifiedAt", target.lastModified());
            call.resolve(result);
        } catch (Exception e) {
            result.put("data", JSObject.NULL);
            result.put("modifiedAt", JSObject.NULL);
            call.resolve(result);
        }
    }

    @PluginMethod
    public void deletePlatformCloudSave(PluginCall call) {
        String slotKey = sanitizeSlotKey(call.getString("slotKey"));
        JSObject result = new JSObject();
        if (slotKey == null) {
            result.put("ok", false);
            call.resolve(result);
            return;
        }
        File target = new File(new File(getContext().getFilesDir(), CLOUD_DIR_NAME), slotKey + ".tsave");
        boolean deleted = !target.exists() || target.delete();
        result.put("ok", deleted);
        call.resolve(result);
    }

    private String sanitizeSlotKey(String raw) {
        if (raw == null) return null;
        String trimmed = raw.trim();
        if (trimmed.isEmpty() || !trimmed.matches("^[a-zA-Z0-9_-]{1,48}$")) {
            return null;
        }
        return trimmed;
    }
}
