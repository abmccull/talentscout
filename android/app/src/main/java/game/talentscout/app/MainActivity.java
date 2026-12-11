package game.talentscout.app;

import android.content.pm.ActivityInfo;
import android.os.Bundle;
import androidx.core.view.WindowCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(TalentScoutNativePlugin.class);
        super.onCreate(savedInstanceState);

        // Enforce Android 15/16 edge-to-edge drawing; web layer handles insets via --safe-*.
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);

        // Universal form-factor orientation policy:
        // Lock phones (smallestScreenWidthDp < 600) to portrait; allow full rotation on tablets.
        int smallestWidthDp = getResources().getConfiguration().smallestScreenWidthDp;
        if (smallestWidthDp < 600) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        } else {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        }
    }
}
