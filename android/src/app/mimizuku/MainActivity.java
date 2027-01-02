package app.mimizuku;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;

/** Shows the Mimizuku page from edge to edge and links it to Android (see "Android app" in web/app.js). */
public class MainActivity extends Activity {
    private static final int PICK_FILE = 1;

    /** The running activity, for the media controls. Main thread only. */
    static MainActivity current;

    private FrameLayout root;
    private Page web;
    private ValueCallback<Uri[]> pickedFile;
    private volatile String insets = "[0,0]";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        current = this;
        getWindow().setDecorFitsSystemWindows(false);
        root = new FrameLayout(this);
        setContentView(root);
        root.setOnApplyWindowInsetsListener((v, all) -> {
            Insets bars = all.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            Insets keyboard = all.getInsets(WindowInsets.Type.ime());
            // The page draws behind the bars and leaves room for them itself. The sides (camera in
            // landscape) and the keyboard take their space from it.
            v.setPadding(bars.left, 0, bars.right, keyboard.bottom);
            float density = getResources().getDisplayMetrics().density;
            insets = "[" + Math.round(bars.top / density) + ","
                    + (keyboard.bottom > 0 ? 0 : Math.round(bars.bottom / density)) + "]";
            js("mimizuku.insets(..." + insets + ")");
            return WindowInsets.CONSUMED;
        });
        getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        applyMode();
        createWebView();
    }

    private void createWebView() {
        web = new Page(this);
        web.setBackgroundColor(getColor(R.color.background));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false); // it plays with the screen off
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false); // play from the lock screen
        s.setTextZoom(100);
        web.addJavascriptInterface(new Bridge(), "MimizukuApp");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.loadUrl(getString(R.string.server) + "/");
    }

    /** A video stops when its page is hidden, so the page is told it is visible while the media controls are there. */
    private static class Page extends WebView {
        private int visibility = GONE;

        Page(Context context) {
            super(context);
        }

        @Override
        protected void onWindowVisibilityChanged(int visibility) {
            this.visibility = visibility;
            update();
        }

        void update() {
            super.onWindowVisibilityChanged(MediaService.isRunning() ? VISIBLE : visibility);
        }
    }

    /** The media controls appeared or went away. */
    void updateVisibility() {
        if (web != null) web.update();
    }

    /** Runs a script in the page, if the page is loaded. */
    void js(String script) {
        if (web != null) web.evaluateJavascript("window.mimizuku && " + script, null);
    }

    private void back() {
        web.evaluateJavascript("!!(window.mimizuku && mimizuku.back())", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    /** Dark icons on the bars in light mode, light icons in dark mode. */
    private void applyMode() {
        boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        getWindow().getInsetsController().setSystemBarsAppearance(night ? 0 : light, light);
        getWindow().setBackgroundDrawableResource(R.color.background);
        if (web != null) web.setBackgroundColor(getColor(R.color.background));
    }

    @Override
    public void onConfigurationChanged(Configuration config) {
        setTheme(R.style.App); // the page follows the theme for its own light or dark colors
        super.onConfigurationChanged(config);
        applyMode();
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != PICK_FILE || pickedFile == null) return;
        Uri[] files = WebChromeClient.FileChooserParams.parseResult(result, data);
        if (result == RESULT_OK && data != null && data.getClipData() != null) { // several files
            files = new Uri[data.getClipData().getItemCount()];
            for (int i = 0; i < files.length; i++) files[i] = data.getClipData().getItemAt(i).getUri();
        }
        pickedFile.onReceiveValue(files);
        pickedFile = null;
    }

    @Override
    protected void onDestroy() {
        if (current == this) current = null;
        stopService(new Intent(this, MediaService.class));
        if (web != null) web.destroy();
        web = null;
        super.onDestroy();
    }

    /** Called by the page, outside the main thread. Only the Mimizuku server is ever loaded here. */
    private class Bridge {
        @JavascriptInterface
        public String insets() {
            return insets;
        }

        @JavascriptInterface
        public void playback(String state) {
            runOnUiThread(() -> MediaService.update(MainActivity.this, state));
        }
    }

    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl(), server = Uri.parse(getString(R.string.server));
            if (server.getScheme().equals(url.getScheme()) && server.getAuthority().equals(url.getAuthority())) return false;
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, url)); // links in definitions open in the browser
            } catch (ActivityNotFoundException ignored) {
            }
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            js("mimizuku.insets(..." + insets + ")");
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (!request.isForMainFrame() || isFinishing()) return;
            view.loadUrl("about:blank");
            new AlertDialog.Builder(MainActivity.this)
                    .setTitle("Mimizuku Is Not Reachable")
                    .setMessage("Check that Tailscale is on and that the computer is running.")
                    .setPositiveButton("Retry", (d, w) -> view.loadUrl(getString(R.string.server) + "/"))
                    .setNegativeButton("Close", (d, w) -> finish())
                    .setCancelable(false)
                    .show();
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            root.removeView(view); // the page crashed or Android needed its memory: load it again
            view.destroy();
            stopService(new Intent(MainActivity.this, MediaService.class));
            createWebView();
            return true;
        }
    }

    private class Chrome extends WebChromeClient {
        @Override
        public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
            new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton("OK", (d, w) -> result.confirm())
                    .setNegativeButton("Cancel", (d, w) -> result.cancel())
                    .setOnCancelListener(d -> result.cancel())
                    .show();
            return true;
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (pickedFile != null) pickedFile.onReceiveValue(null);
            pickedFile = callback;
            Intent pick = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            // Dictionaries are .zip files, audiobooks are audio. Android often knows an .m4b file as plain data.
            String accept = String.join(",", params.getAcceptTypes());
            pick.putExtra(Intent.EXTRA_MIME_TYPES, accept.contains("audio")
                    ? new String[] {"audio/*", "video/mp4", "application/octet-stream"} : new String[] {"application/zip"});
            try {
                startActivityForResult(pick, PICK_FILE);
            } catch (ActivityNotFoundException e) {
                pickedFile = null;
                return false;
            }
            return true;
        }
    }
}
