package app.panna;

import android.app.Activity;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.ActionMode;
import android.view.KeyEvent;
import android.view.Menu;
import android.view.MenuItem;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** Shows Panna's screens and gives them the few things a web page cannot do on its own. */
public class MainActivity extends Activity {
  // Google keeps this domain unused so that apps can serve their own files from it.
  static final String HOST = "appassets.androidplatform.net", HOME = "https://" + HOST + "/index.html";
  static final Set<String> BOOK_HOSTS = Set.of("www.gutenberg.org", "gutenberg.org", "assets.openstax.org");
  static final int PICK = 1, SAVE = 2;

  FrameLayout root;
  WebView web;
  ValueCallback<Uri[]> picking;
  OutputStream saving;
  final List<Uri> incoming = new ArrayList<>();
  volatile boolean reading, volumeKeys = true;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    root = new FrameLayout(this);
    root.setBackgroundColor(getColor(R.color.paper));
    setContentView(root);
    if (Build.VERSION.SDK_INT >= 30) {
      getWindow().setDecorFitsSystemWindows(false);
      root.setOnApplyWindowInsetsListener((v, in) -> {
        Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
        v.setPadding(i.left, i.top, i.right, i.bottom);
        return WindowInsets.CONSUMED;
      });
    }
    take(getIntent());
    openWeb();
    if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::back);
  }

  void openWeb() {
    web = new PageView(this);
    root.addView(web, new FrameLayout.LayoutParams(-1, -1));
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    s.setSupportZoom(false);
    s.setTextZoom(100);
    web.setBackgroundColor(Color.TRANSPARENT);
    web.setOverScrollMode(View.OVER_SCROLL_NEVER);
    web.addJavascriptInterface(new Bridge(), "PannaAndroid");
    web.setWebViewClient(new Client());
    web.setWebChromeClient(new Chrome());
    WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);
    web.loadUrl(HOME);
  }

  /** Hides Android's own copy/share bar, because Panna shows its own when words are selected. */
  static class PageView extends WebView {
    PageView(Context c) { super(c); }
    /** Pen movements are passed on at once instead of once per frame, so ink follows the tip more closely. */
    @Override public boolean onTouchEvent(MotionEvent e) { if (e.getActionMasked() == MotionEvent.ACTION_DOWN && e.getToolType(0) != MotionEvent.TOOL_TYPE_FINGER) requestUnbufferedDispatch(e); return super.onTouchEvent(e); }
    @Override public ActionMode startActionMode(ActionMode.Callback cb, int type) {
      return super.startActionMode(new ActionMode.Callback2() {
        @Override public boolean onCreateActionMode(ActionMode m, Menu menu) { cb.onCreateActionMode(m, menu); menu.clear(); return true; }
        @Override public boolean onPrepareActionMode(ActionMode m, Menu menu) { menu.clear(); return true; }
        @Override public boolean onActionItemClicked(ActionMode m, MenuItem i) { return false; }
        @Override public void onDestroyActionMode(ActionMode m) { cb.onDestroyActionMode(m); }
        @Override public void onGetContentRect(ActionMode m, View v, android.graphics.Rect r) { r.set(-1, -1, -1, -1); }
      }, type);
    }
  }

  class Client extends WebViewClient {
    @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
      Uri u = r.getUrl();
      if (HOST.equals(u.getHost())) return false;
      if ("https".equals(u.getScheme()) && r.hasGesture()) try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
      return true;
    }

    @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
      Uri u = r.getUrl();
      if (!HOST.equals(u.getHost())) return null;
      String p = u.getPath() == null ? "/" : u.getPath();
      try {
        if (p.equals("/net")) return fetchBook(u.getQueryParameter("u"));
        if (p.startsWith("/incoming/")) {
          Uri file; synchronized (incoming) { file = incoming.get(Integer.parseInt(p.substring(10))); }
          return reply(200, "application/octet-stream", getContentResolver().openInputStream(file), -1);
        }
        if (p.equals("/")) p = "/index.html";
        if (p.contains("..")) return error(404);
        return reply(200, mime(p), getAssets().open("www" + p), -1);
      } catch (IOException | RuntimeException e) { return error(p.equals("/net") ? 502 : 404); }
    }

    @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
      root.removeView(web); web.destroy(); openWeb();
      return true;
    }
  }

  static WebResourceResponse reply(int code, String type, InputStream in, long size) {
    Map<String, String> h = new HashMap<>();
    h.put("Cache-Control", "no-store");
    h.put("X-Content-Type-Options", "nosniff");
    if (size >= 0) h.put("Content-Length", Long.toString(size));
    boolean text = type.startsWith("text/") || type.endsWith("json") || type.endsWith("javascript");
    return new WebResourceResponse(type, text ? "utf-8" : null, code, code == 200 ? "OK" : "Error", h, in);
  }

  static WebResourceResponse error(int code) {
    return reply(code, "text/plain", new ByteArrayInputStream("Not available".getBytes(StandardCharsets.UTF_8)), -1);
  }

  /** Downloads only from the free-book libraries, over https, even when a link redirects. */
  static WebResourceResponse fetchBook(String link) throws IOException {
    for (int hop = 0; hop < 5; hop++) {
      URL u = new URL(link);
      if (!"https".equals(u.getProtocol()) || !BOOK_HOSTS.contains(u.getHost()) || u.getPort() != -1) return error(403);
      HttpURLConnection c = (HttpURLConnection) u.openConnection();
      c.setInstanceFollowRedirects(false);
      c.setConnectTimeout(20000);
      c.setReadTimeout(30000);
      c.setRequestProperty("User-Agent", "Mozilla/5.0 (Android) PannaReader/1");
      c.setRequestProperty("Accept-Encoding", "identity");
      int code = c.getResponseCode();
      if (code >= 300 && code < 400 && c.getHeaderField("Location") != null) { link = new URL(u, c.getHeaderField("Location")).toString(); c.disconnect(); continue; }
      if (code != 200) { c.disconnect(); return error(code == 404 ? 404 : 502); }
      return reply(200, "application/octet-stream", c.getInputStream(), c.getContentLengthLong());
    }
    return error(502);
  }

  static String mime(String p) {
    switch (p.substring(p.lastIndexOf('.') + 1)) {
      case "html": return "text/html";
      case "js": case "mjs": return "text/javascript";
      case "css": return "text/css";
      case "json": return "application/json";
      case "wasm": return "application/wasm";
      case "woff2": return "font/woff2";
      case "svg": return "image/svg+xml";
      case "png": return "image/png";
      default: return "application/octet-stream";
    }
  }

  class Chrome extends WebChromeClient {
    @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
      if (picking != null) picking.onReceiveValue(null);
      picking = cb;
      Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
          .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
      if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE)
        i.putExtra(Intent.EXTRA_MIME_TYPES, new String[] {"application/pdf", "application/epub+zip"});
      try { startActivityForResult(i, PICK); } catch (Exception e) { picking = null; return false; }
      return true;
    }
  }

  @Override protected void onActivityResult(int req, int res, Intent data) {
    if (req == PICK && picking != null) {
      List<Uri> out = new ArrayList<>();
      if (res == RESULT_OK && data != null) {
        ClipData c = data.getClipData();
        if (c != null) for (int i = 0; i < c.getItemCount(); i++) out.add(c.getItemAt(i).getUri());
        else if (data.getData() != null) out.add(data.getData());
      }
      picking.onReceiveValue(out.isEmpty() ? null : out.toArray(new Uri[0]));
      picking = null;
    } else if (req == SAVE) {
      boolean ok = false;
      if (res == RESULT_OK && data != null && data.getData() != null)
        try { saving = getContentResolver().openOutputStream(data.getData(), "wt"); ok = saving != null; } catch (IOException ignored) { }
      js("window.panna&&panna.saveReady(" + ok + ")");
    }
  }

  /** Books opened from another app, such as the file manager. */
  void take(Intent i) {
    if (i == null) return;
    synchronized (incoming) {
      if (Intent.ACTION_VIEW.equals(i.getAction()) && i.getData() != null) incoming.add(i.getData());
      ClipData c = i.getClipData();
      if (c != null && i.getAction() != null && i.getAction().startsWith(Intent.ACTION_SEND))
        for (int n = 0; n < c.getItemCount(); n++) if (c.getItemAt(n).getUri() != null) incoming.add(c.getItemAt(n).getUri());
      incoming.removeIf(u -> !"content".equals(u.getScheme()));
    }
  }

  @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); take(i); js("window.panna&&panna.incoming()"); }

  void js(String code) { runOnUiThread(() -> web.evaluateJavascript(code, null)); }

  void back() {
    web.evaluateJavascript("!!(window.panna&&panna.back())", r -> { if (!"true".equals(r)) moveTaskToBack(true); });
  }

  @Override public void onBackPressed() { back(); }

  @Override public boolean dispatchKeyEvent(KeyEvent e) {
    int k = e.getKeyCode();
    if (reading && volumeKeys && (k == KeyEvent.KEYCODE_VOLUME_DOWN || k == KeyEvent.KEYCODE_VOLUME_UP)) {
      if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) js("window.panna&&panna.turn(" + (k == KeyEvent.KEYCODE_VOLUME_DOWN ? 1 : -1) + ")");
      return true;
    }
    return super.dispatchKeyEvent(e);
  }

  @Override protected void onPause() { super.onPause(); js("window.panna&&panna.flush()"); }

  @Override protected void onDestroy() { hand.close(); root.removeView(web); web.destroy(); super.onDestroy(); }

  final Handwriting hand = new Handwriting(this);

  class Bridge {
    /** Handwriting: each question has a number, and its answer comes back with the same number. */
    @JavascriptInterface public void hand(int id, String what, String json) {
      Handwriting.Answer a = t -> js("window.panna&&panna.hand(" + id + "," + (t == null ? "null" : JSONObject.quote(t)) + ")");
      switch (what) {
        case "state": hand.state(a); break;
        case "get": hand.get(a); break;
        default: hand.read(json, a);
      }
    }

    /** Names of books waiting to be added; each is then read from /incoming/<number>. */
    @JavascriptInterface public String waiting() {
      JSONArray a = new JSONArray();
      synchronized (incoming) {
        for (Uri u : incoming) {
          String name = "Book";
          try (Cursor c = getContentResolver().query(u, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) name = c.getString(0);
          } catch (RuntimeException ignored) { }
          a.put(name);
        }
      }
      return a.toString();
    }

    @JavascriptInterface public void taken() { synchronized (incoming) { incoming.clear(); } }

    @JavascriptInterface public void setReading(boolean on, boolean keys) {
      reading = on; volumeKeys = keys;
      runOnUiThread(() -> {
        if (Build.VERSION.SDK_INT >= 30) {
          WindowInsetsController c = getWindow().getInsetsController();
          if (c == null) return;
          c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
          if (on) c.hide(WindowInsets.Type.systemBars()); else c.show(WindowInsets.Type.systemBars());
        } else getWindow().getDecorView().setSystemUiVisibility(on ? View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION : 0);
      });
    }

    @JavascriptInterface public void keepAwake(boolean on) {
      runOnUiThread(() -> { if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); });
    }

    @JavascriptInterface public void setPaper(String colour, boolean dark) {
      int c; try { c = Color.parseColor(colour); } catch (IllegalArgumentException e) { return; }
      runOnUiThread(() -> {
        root.setBackgroundColor(c);
        if (Build.VERSION.SDK_INT < 35) { getWindow().setStatusBarColor(c); getWindow().setNavigationBarColor(c); }
        if (Build.VERSION.SDK_INT >= 30 && getWindow().getInsetsController() != null) {
          int m = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
          getWindow().getInsetsController().setSystemBarsAppearance(dark ? 0 : m, m);
        }
      });
    }

    /** Saving a backup: ask where, then receive the file in pieces. */
    @JavascriptInterface public void saveAs(String name, String type) {
      runOnUiThread(() -> {
        try { startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(type).putExtra(Intent.EXTRA_TITLE, name), SAVE); }
        catch (Exception e) { js("panna.saveReady(false)"); }
      });
    }

    @JavascriptInterface public boolean savePart(String base64) {
      try { saving.write(Base64.decode(base64, Base64.NO_WRAP)); return true; } catch (Exception e) { return false; }
    }

    @JavascriptInterface public boolean saveDone() {
      try { saving.close(); return true; } catch (Exception e) { return false; } finally { saving = null; }
    }
  }
}
