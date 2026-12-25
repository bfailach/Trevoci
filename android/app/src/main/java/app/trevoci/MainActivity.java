package app.trevoci;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Base64;
import android.util.Log;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.Charset;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Thin native shell. The interface lives in assets/www; this class supplies what a
 * web page cannot do well on Android: speech recognition, speech output, and
 * encrypted storage for the API key.
 */
public class MainActivity extends Activity {
    private static final String TAG = "Trevoci";
    /** Host that Android reserves for serving an app's own assets. */
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/index.html";
    private static final int REQUEST_MIC = 1;
    private static final String KEY_ALIAS = "trevoci_api_key";
    private static final Charset UTF8 = Charset.forName("UTF-8");

    private WebView web;
    private SpeechRecognizer recognizer;
    private TextToSpeech tts;
    private boolean ttsReady;
    private String pendingListenLanguage;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        setContentView(web, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        web.setWebViewClient(new AssetClient());
        web.addJavascriptInterface(new Bridge(), "Native");
        web.loadUrl(START_URL);

        tts = new TextToSpeech(this, new TextToSpeech.OnInitListener() {
            @Override
            public void onInit(int status) {
                ttsReady = status == TextToSpeech.SUCCESS;
                if (ttsReady) {
                    tts.setOnUtteranceProgressListener(new SpeechProgress());
                }
                emit("ttsReady", json("ok", ttsReady));
            }
        });
    }

    @Override
    protected void onPause() {
        super.onPause();
        releaseRecognizer();
        if (tts != null) {
            tts.stop();
        }
        // Android's own permission dialog also pauses the activity.
        emit("paused", json("askingPermission", pendingListenLanguage != null));
    }

    @Override
    protected void onDestroy() {
        releaseRecognizer();
        if (tts != null) {
            tts.shutdown();
        }
        web.destroy();
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.handleBack ? window.handleBack() : false", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) {
                    finish();
                }
            }
        });
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        if (code != REQUEST_MIC) {
            return;
        }
        String language = pendingListenLanguage;
        pendingListenLanguage = null;
        if (language == null) {
            return;
        }
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            listen(language);
        } else {
            emit("speechError", json("code", SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS));
        }
    }

    // ---- Speech recognition -------------------------------------------------

    private void listen(String language) {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            pendingListenLanguage = language;
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQUEST_MIC);
            return;
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            emit("speechError", json("code", -1));
            return;
        }
        tts.stop();
        releaseRecognizer();
        recognizer = SpeechRecognizer.createSpeechRecognizer(this);
        recognizer.setRecognitionListener(new Listener(recognizer));

        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, language);
        intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        // Learners pause mid-sentence. The recognizer may ignore this hint.
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2000L);
        recognizer.startListening(intent);
    }

    private void releaseRecognizer() {
        if (recognizer != null) {
            recognizer.destroy();
            recognizer = null;
        }
    }

    private final class Listener implements RecognitionListener {
        private final SpeechRecognizer owner;

        Listener(SpeechRecognizer owner) {
            this.owner = owner;
        }

        private boolean stale() {
            return owner != recognizer;
        }

        private String best(Bundle bundle) {
            ArrayList<String> texts = bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            return texts == null || texts.isEmpty() ? "" : texts.get(0);
        }

        @Override
        public void onReadyForSpeech(Bundle params) {
            if (!stale()) {
                emit("listening", new JSONObject());
            }
        }

        @Override
        public void onPartialResults(Bundle partial) {
            if (!stale()) {
                emit("partial", json("text", best(partial)));
            }
        }

        @Override
        public void onResults(Bundle results) {
            if (!stale()) {
                String text = best(results);
                releaseRecognizer();
                emit("heard", json("text", text));
            }
        }

        @Override
        public void onError(int error) {
            if (!stale()) {
                releaseRecognizer();
                emit("speechError", json("code", error));
            }
        }

        @Override public void onBeginningOfSpeech() { }
        @Override public void onRmsChanged(float rms) { }
        @Override public void onBufferReceived(byte[] buffer) { }
        @Override public void onEndOfSpeech() { }
        @Override public void onEvent(int type, Bundle params) { }
    }

    // ---- Speech output ------------------------------------------------------

    private final class SpeechProgress extends UtteranceProgressListener {
        @Override
        public void onStart(String id) {
            emit("speakStart", json("id", id));
        }

        @Override
        public void onDone(String id) {
            emit("speakEnd", json("id", id));
        }

        @Override
        public void onStop(String id, boolean interrupted) {
            emit("speakStopped", json("id", id));
        }

        @Override
        public void onError(String id) {
            emit("speakFailed", json("id", id));
        }

        @Override
        public void onError(String id, int code) {
            emit("speakFailed", json("id", id));
        }
    }

    // ---- API key storage ----------------------------------------------------

    private SharedPreferences prefs() {
        return getSharedPreferences("secrets", Context.MODE_PRIVATE);
    }

    private SecretKey secretKey() throws GeneralSecurityException, IOException {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(KEY_ALIAS)) {
            return (SecretKey) store.getKey(KEY_ALIAS, null);
        }
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build());
        return generator.generateKey();
    }

    // ---- Bridge to the interface --------------------------------------------

    /** Methods here run on a WebView thread, so work on views and speech is posted. */
    private final class Bridge {
        @JavascriptInterface
        public void listen(final String language) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    MainActivity.this.listen(language);
                }
            });
        }

        /** Stops recording and lets the recognizer return what it has. */
        @JavascriptInterface
        public void finishListening() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (recognizer != null) {
                        recognizer.stopListening();
                    }
                }
            });
        }

        @JavascriptInterface
        public void cancelListening() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    releaseRecognizer();
                }
            });
        }

        @JavascriptInterface
        public void speak(final String id, final String text, final String language, final float rate) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (!ttsReady || tts.setLanguage(Locale.forLanguageTag(language)) < 0) {
                        emit("voiceMissing", json("id", id));
                        return;
                    }
                    tts.setSpeechRate(rate);
                    if (tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, id) != TextToSpeech.SUCCESS) {
                        emit("speakFailed", json("id", id));
                    }
                }
            });
        }

        @JavascriptInterface
        public void stopSpeaking() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    tts.stop();
                }
            });
        }

        @JavascriptInterface
        public void openVoiceSettings() {
            open(new Intent("com.android.settings.TTS_SETTINGS"));
        }

        @JavascriptInterface
        public void share(String text) {
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("text/plain");
            send.putExtra(Intent.EXTRA_TEXT, text);
            open(Intent.createChooser(send, null));
        }

        @JavascriptInterface
        public boolean saveKey(String key) {
            if (key.isEmpty()) {
                return prefs().edit().clear().commit();
            }
            try {
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.ENCRYPT_MODE, secretKey());
                return prefs().edit()
                        .putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
                        .putString("key", Base64.encodeToString(cipher.doFinal(key.getBytes(UTF8)), Base64.NO_WRAP))
                        .commit();
            } catch (GeneralSecurityException | IOException e) {
                Log.e(TAG, "Could not store the API key", e);
                return false;
            }
        }

        @JavascriptInterface
        public String loadKey() {
            String iv = prefs().getString("iv", null);
            String key = prefs().getString("key", null);
            if (iv == null || key == null) {
                return "";
            }
            try {
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, secretKey(),
                        new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)));
                return new String(cipher.doFinal(Base64.decode(key, Base64.NO_WRAP)), UTF8);
            } catch (GeneralSecurityException | IOException e) {
                Log.e(TAG, "Could not read the API key", e);
                return "";
            }
        }
    }

    private void open(final Intent intent) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    startActivity(intent);
                } catch (ActivityNotFoundException e) {
                    Log.w(TAG, "No app can open this", e);
                    emit("openFailed", new JSONObject());
                }
            }
        });
    }

    private void emit(final String name, final JSONObject data) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (!isDestroyed()) {
                    web.evaluateJavascript("window.onNative && window.onNative("
                            + JSONObject.quote(name) + "," + data + ")", null);
                }
            }
        });
    }

    private static JSONObject json(String key, Object value) {
        try {
            return new JSONObject().put(key, value);
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        }
    }

    // ---- Local pages --------------------------------------------------------

    private final class AssetClient extends WebViewClient {
        private final Map<String, String> types = new HashMap<String, String>();

        AssetClient() {
            types.put("html", "text/html");
            types.put("js", "text/javascript");
            types.put("css", "text/css");
            types.put("woff2", "font/woff2");
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (!HOST.equals(url.getHost())) {
                return null;
            }
            String path = url.getPath();
            String type = types.get(path.substring(path.lastIndexOf('.') + 1));
            try {
                return new WebResourceResponse(type, "UTF-8", getAssets().open("www" + path));
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                        new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
            }
        }

        /**
         * The bridge must never be exposed to another site, so links open in the browser.
         * Added in API 24, so there is no Override annotation when compiling against 23.
         */
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (HOST.equals(url.getHost())) {
                return false;
            }
            if ("https".equals(url.getScheme())) {
                open(new Intent(Intent.ACTION_VIEW, url));
            }
            return true;
        }
    }
}
