package io.github.nichejarmaa.jphq;

import android.content.Intent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Text handed to the app by other apps: the share sheet (ACTION_SEND) and the text-selection menu
 * (ACTION_PROCESS_TEXT, "Japanese HQ" next to Copy). The app saves it to the lookup inbox
 * (src/mobile/native.ts). A share that starts the app is kept until the page asks for it with
 * take(); one that arrives while the app runs is sent as a "shared" event.
 */
@CapacitorPlugin(name = "ShareIntent")
public class ShareIntentPlugin extends Plugin {

    private JSObject pending;

    @Override
    public void load() {
        pending = read(getActivity().getIntent());
        // Don't hand the same share over again when Android recreates the activity.
        if (pending != null) getActivity().setIntent(new Intent(Intent.ACTION_MAIN));
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        JSObject shared = read(intent);
        if (shared == null) return;
        pending = null;
        notifyListeners("shared", shared, true);
    }

    @PluginMethod
    public void take(PluginCall call) {
        JSObject result = pending != null ? pending : new JSObject();
        pending = null;
        call.resolve(result);
    }

    private static JSObject read(Intent intent) {
        if (intent == null || intent.getAction() == null) return null;
        String text = null;
        String title = null;
        if (Intent.ACTION_SEND.equals(intent.getAction()) && "text/plain".equals(intent.getType())) {
            text = intent.getStringExtra(Intent.EXTRA_TEXT);
            title = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        } else if (Intent.ACTION_PROCESS_TEXT.equals(intent.getAction())) {
            CharSequence selected = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT);
            if (selected != null) text = selected.toString();
        }
        if (text == null || text.trim().isEmpty()) return null;
        JSObject out = new JSObject();
        out.put("text", text);
        if (title != null) out.put("title", title);
        out.put("via", Intent.ACTION_PROCESS_TEXT.equals(intent.getAction()) ? "selection" : "share");
        return out;
    }
}
