package io.github.nichejarmaa.jphq;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;

/**
 * Speech input with Android's own speech recogniser (src/lib/hear.ts, wired up in src/mobile/native.ts).
 * listen() resolves with the recogniser's guesses (best first) once you stop speaking; "partial"
 * events carry the text so far. The on-device recogniser is used when the phone has one for
 * Japanese (Android 12+); otherwise the phone's default speech service, which may use the network.
 */
@CapacitorPlugin(
    name = "SpeechInput",
    permissions = { @Permission(strings = { Manifest.permission.RECORD_AUDIO }, alias = "microphone") }
)
public class SpeechInputPlugin extends Plugin {

    private SpeechRecognizer recognizer;
    private PluginCall active;
    private boolean onDeviceFailed = false;

    @PluginMethod
    public void available(PluginCall call) {
        JSObject r = new JSObject();
        r.put("available", SpeechRecognizer.isRecognitionAvailable(getContext()));
        r.put("onDevice", onDevice());
        call.resolve(r);
    }

    @PluginMethod
    public void listen(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "afterPermission");
            return;
        }
        start(call);
    }

    @PermissionCallback
    private void afterPermission(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) start(call);
        else call.reject("Microphone access was refused. Allow it for Japanese HQ in Android settings and try again.", "denied");
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getActivity().runOnUiThread(() -> { if (recognizer != null) recognizer.stopListening(); });
        call.resolve();
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (active != null) { active.reject("Cancelled", "cancelled"); active = null; }
            destroy();
        });
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        destroy();
    }

    private boolean onDevice() {
        return !onDeviceFailed && Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext());
    }

    private void destroy() {
        if (recognizer != null) {
            recognizer.destroy();
            recognizer = null;
        }
    }

    private void start(PluginCall call) {
        String lang = call.getString("lang", "ja-JP");
        getActivity().runOnUiThread(() -> {
            if (active != null) active.reject("Cancelled", "cancelled");
            destroy();
            active = call;
            final boolean device = onDevice();
            recognizer = device && Build.VERSION.SDK_INT >= 31
                ? SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext())
                : SpeechRecognizer.createSpeechRecognizer(getContext());
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5);
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());
            recognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle params) {}
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float rmsdB) {}
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onEvent(int eventType, Bundle params) {}

                @Override
                public void onPartialResults(Bundle partial) {
                    ArrayList<String> texts = partial.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (texts == null || texts.isEmpty()) return;
                    JSObject e = new JSObject();
                    e.put("text", texts.get(0));
                    notifyListeners("partial", e);
                }

                @Override
                public void onResults(Bundle results) {
                    ArrayList<String> texts = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    JSObject r = new JSObject();
                    r.put("texts", new JSArray(texts != null ? texts : new ArrayList<String>()));
                    r.put("onDevice", device);
                    if (active == call) active = null;
                    call.resolve(r);
                    destroy();
                }

                @Override
                public void onError(int error) {
                    // The on-device recogniser without Japanese: fall back to the default one, once.
                    boolean language = error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED || error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE;
                    if (device && language) {
                        onDeviceFailed = true;
                        destroy();
                        active = null;
                        start(call);
                        return;
                    }
                    if (active == call) active = null;
                    call.reject(message(error), String.valueOf(error));
                    destroy();
                }
            });
            recognizer.startListening(intent);
        });
    }

    private static String message(int error) {
        switch (error) {
            case SpeechRecognizer.ERROR_NO_MATCH:
                return "Couldn't make out any words. Try again a little closer to the phone.";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                return "Didn't hear anything. Speak after pressing the button.";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
            case SpeechRecognizer.ERROR_SERVER:
                return "The phone's speech service needs the internet. Install offline Japanese speech recognition to use it offline.";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "Microphone access was refused. Allow it for Japanese HQ in Android settings and try again.";
            case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED:
            case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE:
                return "This phone's speech service doesn't have Japanese. Add Japanese in its settings (Google voice typing → languages).";
            case SpeechRecognizer.ERROR_AUDIO:
                return "Couldn't record from the microphone. Another app may be using it; close it and try again.";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                return "The speech service is busy. Try again in a moment.";
            default:
                return "Speech recognition stopped (error " + error + "). Try again.";
        }
    }
}
