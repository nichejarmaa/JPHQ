package io.github.nichejarmaa.jphq;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // App-local plugins must be registered before the bridge starts.
        registerPlugin(ApkInstallerPlugin.class);
        registerPlugin(ShareIntentPlugin.class);
        registerPlugin(SpeechInputPlugin.class);
        registerPlugin(JapaneseSpeechPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
