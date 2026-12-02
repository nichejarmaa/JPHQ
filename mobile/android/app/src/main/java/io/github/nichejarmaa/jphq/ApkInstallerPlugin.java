package io.github.nichejarmaa.jphq;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;

/**
 * Self-update: hands a downloaded APK (in the app's cache folder) to Android's package installer,
 * which always asks the user to confirm. Used by src/mobile/updates.ts.
 */
@CapacitorPlugin(name = "ApkInstaller")
public class ApkInstallerPlugin extends Plugin {

    @PluginMethod
    public void install(PluginCall call) {
        String path = call.getString("path");
        if (path == null || path.isEmpty()) {
            call.reject("No file given");
            return;
        }
        File file = path.startsWith("file:") ? new File(Uri.parse(path).getPath()) : new File(path);
        if (!file.isFile()) {
            call.reject("The downloaded update was not found");
            return;
        }
        Context context = getContext();
        JSObject result = new JSObject();

        // Android asks once per app for "Install unknown apps"; send the user there first.
        if (!context.getPackageManager().canRequestPackageInstalls()) {
            Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.getPackageName()));
            settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(settings);
            result.put("started", false);
            result.put("needsPermission", true);
            call.resolve(result);
            return;
        }

        Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", file);
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(intent);
        result.put("started", true);
        call.resolve(result);
    }
}
