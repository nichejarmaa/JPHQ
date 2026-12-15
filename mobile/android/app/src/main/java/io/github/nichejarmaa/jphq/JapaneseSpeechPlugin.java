package io.github.nichejarmaa.jphq;

import android.content.Intent;
import android.media.AudioAttributes;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Japanese text-to-speech with the phone's own speech engines (src/lib/speech.ts, wired up in
 * src/mobile/native.ts). Phones often have more than one engine (Samsung's and Google's), and only
 * one of them may have a Japanese voice, so every engine is tried, the default first, and the first
 * with a Japanese voice installed is used. status() waits until that check is done: an engine that
 * is still starting up answers "no Japanese" to everything.
 */
@CapacitorPlugin(name = "JapaneseSpeech")
public class JapaneseSpeechPlugin extends Plugin {

    private TextToSpeech tts;
    private String engine = "";
    private boolean japanese = false;
    private boolean checked = false;
    private int round = 0;
    private final List<PluginCall> waiting = new ArrayList<>();
    private final Map<String, PluginCall> speaking = new HashMap<>();

    @Override
    public void load() {
        check();
    }

    /** Resolves once the engines have been checked: { japanese, engine, voices }. */
    @PluginMethod
    public void status(PluginCall call) {
        synchronized (this) {
            if (!checked) {
                waiting.add(call);
                return;
            }
        }
        call.resolve(result());
    }

    /** Checks the engines again (a voice may have been installed meanwhile), then resolves like status(). */
    @PluginMethod
    public void recheck(PluginCall call) {
        synchronized (this) {
            waiting.add(call);
        }
        check();
    }

    /** Resolves when the text has been said, or when it is cut off by stop() or the next speak(). */
    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        TextToSpeech t;
        synchronized (this) {
            t = japanese ? tts : null;
        }
        if (t == null) {
            call.reject("No Japanese voice");
            return;
        }
        Voice voice = null;
        String name = call.getString("voice");
        if (name != null) {
            for (Voice v : japaneseVoices(t)) if (v.getName().equals(name)) voice = v;
        }
        if (voice != null) t.setVoice(voice);
        else t.setLanguage(Locale.JAPAN);
        t.setSpeechRate(call.getFloat("rate", 1f));
        t.setPitch(call.getFloat("pitch", 1f));
        String id = UUID.randomUUID().toString();
        synchronized (this) {
            speaking.put(id, call);
        }
        if (t.speak(text, TextToSpeech.QUEUE_FLUSH, null, id) != TextToSpeech.SUCCESS) finished(id);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        TextToSpeech t;
        synchronized (this) {
            t = tts;
        }
        if (t != null) t.stop();
        finishAll();
        call.resolve();
    }

    /** Opens Android's text-to-speech settings (preferred engine, voice downloads). */
    @PluginMethod
    public void openSettings(PluginCall call) {
        try {
            Intent intent = new Intent("com.android.settings.TTS_SETTINGS");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Couldn't open the text-to-speech settings");
        }
    }

    @Override
    protected void handleOnDestroy() {
        synchronized (this) {
            round++;
            if (tts != null) tts.shutdown();
            tts = null;
        }
    }

    // ---- Choosing an engine

    private void check() {
        final int r;
        synchronized (this) {
            r = ++round;
        }
        // A first instance only to list the engines (that works before it has finished starting).
        final TextToSpeech[] lister = new TextToSpeech[1];
        lister[0] = new TextToSpeech(getContext(), (status) -> {
            List<String> order = new ArrayList<>();
            List<String> labels = new ArrayList<>();
            String preferred = lister[0].getDefaultEngine();
            for (TextToSpeech.EngineInfo e : lister[0].getEngines()) {
                boolean first = e.name.equals(preferred);
                order.add(first ? 0 : order.size(), e.name);
                labels.add(first ? 0 : labels.size(), e.label);
            }
            lister[0].shutdown();
            tryEngine(r, order, labels, 0, null, null);
        });
    }

    // Starts engine i; keeps the first with a Japanese voice installed. An engine that only says it
    // supports Japanese (its voice may still need downloading) is kept as a fallback.
    private void tryEngine(int r, List<String> order, List<String> labels, int i, TextToSpeech fallback, String fallbackLabel) {
        if (i >= order.size()) {
            done(r, fallback, fallbackLabel);
            return;
        }
        final TextToSpeech[] t = new TextToSpeech[1];
        t[0] = new TextToSpeech(getContext(), (status) -> {
            boolean ok = status == TextToSpeech.SUCCESS;
            if (ok && !japaneseVoices(t[0]).isEmpty()) {
                if (fallback != null) fallback.shutdown();
                done(r, t[0], labels.get(i));
            } else if (ok && fallback == null && supportsJapanese(t[0])) {
                tryEngine(r, order, labels, i + 1, t[0], labels.get(i));
            } else {
                t[0].shutdown();
                tryEngine(r, order, labels, i + 1, fallback, fallbackLabel);
            }
        }, order.get(i));
    }

    private void done(int r, TextToSpeech chosen, String label) {
        List<PluginCall> calls;
        synchronized (this) {
            if (r != round) {
                if (chosen != null) chosen.shutdown();
                return;
            }
            if (tts != null && tts != chosen) tts.shutdown();
            tts = chosen;
            engine = label == null ? "" : label;
            japanese = chosen != null;
            checked = true;
            calls = new ArrayList<>(waiting);
            waiting.clear();
        }
        if (chosen != null) {
            chosen.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            );
            chosen.setOnUtteranceProgressListener(
                new UtteranceProgressListener() {
                    @Override
                    public void onStart(String id) {}

                    @Override
                    public void onDone(String id) {
                        finished(id);
                    }

                    @Override
                    public void onError(String id) {
                        finished(id);
                    }

                    @Override
                    public void onStop(String id, boolean interrupted) {
                        finished(id);
                    }
                }
            );
        }
        JSObject res = result();
        for (PluginCall c : calls) c.resolve(res);
    }

    private synchronized JSObject result() {
        JSObject r = new JSObject();
        r.put("japanese", japanese);
        r.put("engine", engine);
        JSArray names = new JSArray();
        if (tts != null) for (Voice v : japaneseVoices(tts)) names.put(v.getName());
        r.put("voices", names);
        return r;
    }

    private void finished(String id) {
        PluginCall call;
        synchronized (this) {
            call = speaking.remove(id);
        }
        if (call != null) call.resolve();
    }

    private void finishAll() {
        List<PluginCall> calls;
        synchronized (this) {
            calls = new ArrayList<>(speaking.values());
            speaking.clear();
        }
        for (PluginCall c : calls) c.resolve();
    }

    // Japanese voices that are installed (not ones the engine would still have to download), by name.
    private static List<Voice> japaneseVoices(TextToSpeech t) {
        List<Voice> out = new ArrayList<>();
        try {
            Set<Voice> all = t.getVoices();
            if (all != null) for (Voice v : all) {
                if (!"ja".equals(v.getLocale().getLanguage())) continue;
                Set<String> features = v.getFeatures();
                if (features != null && features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                out.add(v);
            }
        } catch (Exception ignored) {}
        Collections.sort(out, (a, b) -> a.getName().compareTo(b.getName()));
        return out;
    }

    private static boolean supportsJapanese(TextToSpeech t) {
        try {
            return t.isLanguageAvailable(Locale.JAPAN) >= TextToSpeech.LANG_AVAILABLE;
        } catch (Exception e) {
            return false;
        }
    }
}
