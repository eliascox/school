package bd.edu.school.bhsapp;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.AssetManager;
import android.graphics.Bitmap;
import android.graphics.Insets;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URLDecoder;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * BHS APP v3.5.1 — Live-First Hybrid Official Android Container
 *
 * - Online: loads `https://baraitalihs.vercel.app/mobile-app/` directly (same-origin /api/*,
 *   HttpOnly cookies, Supabase Auth, teacher/guardian login, OTP recovery & instant web updates).
 * - Offline fallback: unconditionally intercepts `BUILTIN_HOST` (`assets/www/mobile-app/index.html`)
 *   even when falling back from `LIVE_MODE` so users never hit `ERR_INTERNET_DISCONNECTED` or 404.
 * - Native Android 7–15 WindowInsets (status bar, 3-button/gesture navigation bar & IME keyboard)
 *   so the bottom navigation bar NEVER gets overlapped by system buttons on any Android phone.
 * - Persistent CookieManager (`setAcceptCookie(true)` + `flush()` on pause) for seamless re-entry.
 * - Native 1-tap `tel:` phone dialer (`ACTION_DIAL`), SMS, Mailto, WhatsApp, and file upload.
 */
public class MainActivity extends Activity {

    private static final String PREFS_NAME = "BhsAppPrefsV5";
    private static final String KEY_SERVER_URL = "server_url";
    private static final String LIVE_MODE = "live://baraitalihs";
    private static final String BUILTIN_MODE = "builtin://bhsapp";
    private static final String LIVE_HOST = "baraitalihs.vercel.app";
    private static final String DEFAULT_LIVE_URL = "https://" + LIVE_HOST + "/mobile-app/";
    private static final String BUILTIN_HOST = "bhsedu-e0906.firebaseapp.com";
    private static final String DEFAULT_BUILTIN_URL = "https://" + BUILTIN_HOST + "/mobile-app/";
    private static final String ASSETS_WWW_PREFIX = "www/";
    private static final int FILE_CHOOSER_RESULT_CODE = 1001;

    private WebView webView;
    private ProgressBar progressBar;
    private LinearLayout layoutOffline;
    private Button btnUseBuiltinOffline;
    private Button btnRetryOffline;
    private Button btnChangeUrlOffline;

    private ValueCallback<Uri[]> fileUploadCallback;
    private SharedPreferences prefs;
    private long lastBackPressAt = 0L;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);
        applySystemBarInsets();

        prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);

        webView = findViewById(R.id.webView);
        progressBar = findViewById(R.id.progressBar);
        layoutOffline = findViewById(R.id.layoutOffline);
        btnUseBuiltinOffline = findViewById(R.id.btnUseBuiltinOffline);
        btnRetryOffline = findViewById(R.id.btnRetryOffline);
        btnChangeUrlOffline = findViewById(R.id.btnChangeUrlOffline);

        setupWebView();
        setupListeners();
        loadPortalUrl();
    }

    private void applySystemBarInsets() {
        final View rootView = findViewById(R.id.rootContainer);
        if (rootView != null) {
            rootView.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
                @Override
                public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                    int left = 0;
                    int top = 0;
                    int right = 0;
                    int bottom = 0;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        Insets bars = insets.getInsets(
                            WindowInsets.Type.systemBars() | WindowInsets.Type.ime()
                        );
                        left = bars.left;
                        top = bars.top;
                        right = bars.right;
                        bottom = bars.bottom;
                    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT_WATCH) {
                        left = insets.getSystemWindowInsetLeft();
                        top = insets.getSystemWindowInsetTop();
                        right = insets.getSystemWindowInsetRight();
                        bottom = insets.getSystemWindowInsetBottom();
                    }
                    v.setPadding(left, top, right, bottom);
                    return insets;
                }
            });
            rootView.requestApplyInsets();
        }

        // Crisp dark system Back/Home/Recents icons on white Android navigation bar
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.setSystemBarsAppearance(
                    WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,
                    WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
                );
            }
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            View decor = getWindow().getDecorView();
            if (decor != null) {
                int flags = decor.getSystemUiVisibility();
                decor.setSystemUiVisibility(flags | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
            }
        }
    }

    private boolean isUsingBuiltinMode() {
        String saved = prefs.getString(KEY_SERVER_URL, LIVE_MODE);
        if (saved == null || saved.trim().isEmpty()) {
            return false;
        }
        return BUILTIN_MODE.equalsIgnoreCase(saved.trim());
    }

    private boolean isUsingLiveMode() {
        String saved = prefs.getString(KEY_SERVER_URL, LIVE_MODE);
        if (saved == null || saved.trim().isEmpty()) {
            return true;
        }
        return LIVE_MODE.equalsIgnoreCase(saved.trim());
    }

    private void setupWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setCacheMode(
            isNetworkAvailable() ? WebSettings.LOAD_DEFAULT : WebSettings.LOAD_CACHE_ELSE_NETWORK
        );
        String defaultUa = settings.getUserAgentString();
        if (defaultUa != null && !defaultUa.contains("BHSApp/")) {
            settings.setUserAgentString(defaultUa + " BHSApp/3.5.1");
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
            CookieManager cookieManager = CookieManager.getInstance();
            cookieManager.setAcceptCookie(true);
            cookieManager.setAcceptThirdPartyCookies(webView, true);
        } else {
            CookieManager.getInstance().setAcceptCookie(true);
        }

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (newProgress < 100) {
                    progressBar.setVisibility(View.VISIBLE);
                    progressBar.setProgress(newProgress);
                } else {
                    progressBar.setVisibility(View.GONE);
                }
            }

            @Override
            public boolean onShowFileChooser(
                WebView webView,
                ValueCallback<Uri[]> filePathCallback,
                FileChooserParams fileChooserParams
            ) {
                if (fileUploadCallback != null) {
                    fileUploadCallback.onReceiveValue(null);
                }
                fileUploadCallback = filePathCallback;

                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                startActivityForResult(
                    Intent.createChooser(intent, "ফাইল নির্বাচন করুন"),
                    FILE_CHOOSER_RESULT_CODE
                );
                return true;
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (request == null || request.getUrl() == null) {
                    return super.shouldInterceptRequest(view, request);
                }

                Uri uri = request.getUrl();
                String host = uri.getHost();
                // Always serve bundled offline assets for BUILTIN_HOST — even when LIVE_MODE falls back offline!
                if (host == null || !BUILTIN_HOST.equalsIgnoreCase(host)) {
                    // Let live Vercel app, Supabase Cloud, Google APIs & external media go straight to network
                    return super.shouldInterceptRequest(view, request);
                }

                String rawPath = uri.getPath();
                if (rawPath != null && (rawPath.startsWith("/__/") || rawPath.startsWith("/api/"))) {
                    // Never return 404 for auth helper paths or live API requests
                    return super.shouldInterceptRequest(view, request);
                }

                return serveBundledAsset(rawPath, request.isForMainFrame());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();

                // Native Server & Connection Settings deep link
                if (url.startsWith("bhsapp://settings")) {
                    showServerUrlDialog();
                    return true;
                }

                // 1-Tap Absentee Guardian & Teacher Phone Dialer (ACTION_DIAL needs zero scary permissions)
                if (url.startsWith("tel:")) {
                    try {
                        Intent dialIntent = new Intent(Intent.ACTION_DIAL, Uri.parse(url));
                        startActivity(dialIntent);
                        return true;
                    } catch (Exception e) {
                        Toast.makeText(MainActivity.this, "ফোন ডায়ালার চালু করা যায়নি", Toast.LENGTH_SHORT).show();
                        return true;
                    }
                }

                // SMS, Email, WhatsApp external links
                if (
                    url.startsWith("sms:") ||
                    url.startsWith("mailto:") ||
                    url.startsWith("whatsapp:") ||
                    url.startsWith("https://wa.me/")
                ) {
                    try {
                        Intent extIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                        startActivity(extIntent);
                        return true;
                    } catch (Exception e) {
                        return true;
                    }
                }

                return false;
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                layoutOffline.setVisibility(View.GONE);
                webView.setVisibility(View.VISIBLE);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    Uri reqUri = request.getUrl();
                    String reqHost = reqUri != null ? reqUri.getHost() : null;
                    boolean alreadyOnBuiltin = reqHost != null && BUILTIN_HOST.equalsIgnoreCase(reqHost);
                    int code = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? error.getErrorCode() : -1;
                    if (code != WebViewClient.ERROR_UNSUPPORTED_SCHEME && !alreadyOnBuiltin) {
                        if (isUsingLiveMode()) {
                            // Graceful automatic offline fallback to bundled assets/www/mobile-app/
                            webView.loadUrl(DEFAULT_BUILTIN_URL);
                        } else {
                            showOfflineScreen();
                        }
                    }
                }
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {
                // Catch 404/500+ on custom URLs so the user NEVER gets stuck on a blank 404 page
                if (request.isForMainFrame() && !isUsingBuiltinMode() && errorResponse.getStatusCode() >= 400) {
                    showOfflineScreen();
                }
            }
        });
    }

    private WebResourceResponse serveBundledAsset(String rawPath, boolean isMainFrame) {
        AssetManager assets = getAssets();
        String decodedPath = rawPath == null ? "" : rawPath;
        try {
            decodedPath = URLDecoder.decode(decodedPath, "UTF-8");
        } catch (Exception ignored) {
            // Keep rawPath if decoding fails
        }

        // Strip leading slashes and guard against path traversal
        while (decodedPath.startsWith("/")) {
            decodedPath = decodedPath.substring(1);
        }
        if (decodedPath.contains("..")) {
            return makeNotFoundResponse();
        }

        String resolvedAssetPath = null;
        InputStream stream = null;

        // Build candidate lookup paths inside assets/www/
        String[] candidates;
        if (decodedPath.isEmpty()) {
            candidates = new String[] { ASSETS_WWW_PREFIX + "index.html" };
        } else if (decodedPath.endsWith("/")) {
            candidates = new String[] { ASSETS_WWW_PREFIX + decodedPath + "index.html" };
        } else {
            candidates = new String[] {
                ASSETS_WWW_PREFIX + decodedPath,
                ASSETS_WWW_PREFIX + decodedPath + "/index.html",
                ASSETS_WWW_PREFIX + decodedPath + ".html"
            };
        }

        for (String candidate : candidates) {
            stream = tryOpenAsset(assets, candidate);
            if (stream != null) {
                resolvedAssetPath = candidate;
                break;
            }
        }

        // Main-frame fallback to bundled mobile-app entry so users never hit a dead 404 screen
        if (stream == null && isMainFrame) {
            resolvedAssetPath = ASSETS_WWW_PREFIX + "mobile-app/index.html";
            stream = tryOpenAsset(assets, resolvedAssetPath);
        }

        if (stream == null || resolvedAssetPath == null) {
            return makeNotFoundResponse();
        }

        String mimeType = guessMimeType(resolvedAssetPath);
        String encoding = isTextMimeType(mimeType) ? "UTF-8" : null;
        Map<String, String> headers = new HashMap<String, String>();
        if (resolvedAssetPath.contains("/_next/static/")) {
            headers.put("Cache-Control", "public, max-age=31536000, immutable");
        } else {
            headers.put("Cache-Control", "no-cache");
        }

        return new WebResourceResponse(mimeType, encoding, 200, "OK", headers, stream);
    }

    private InputStream tryOpenAsset(AssetManager assets, String assetPath) {
        try {
            return assets.open(assetPath);
        } catch (IOException e) {
            return null;
        }
    }

    private WebResourceResponse makeNotFoundResponse() {
        Map<String, String> headers = new HashMap<String, String>();
        headers.put("Cache-Control", "no-store");
        return new WebResourceResponse(
            "text/plain",
            "UTF-8",
            404,
            "Not Found",
            headers,
            new ByteArrayInputStream(new byte[0])
        );
    }

    private String guessMimeType(String path) {
        String lower = path.toLowerCase(Locale.US);
        if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json") || lower.endsWith(".webmanifest")) return "application/json";
        if (lower.endsWith(".txt")) return "text/plain";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".gif")) return "image/gif";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        if (lower.endsWith(".ttf")) return "font/ttf";
        if (lower.endsWith(".xml")) return "text/xml";
        return "application/octet-stream";
    }

    private boolean isTextMimeType(String mimeType) {
        return mimeType.startsWith("text/")
            || "application/javascript".equals(mimeType)
            || "application/json".equals(mimeType)
            || "image/svg+xml".equals(mimeType);
    }

    private void setupListeners() {
        btnUseBuiltinOffline.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.edit().putString(KEY_SERVER_URL, BUILTIN_MODE).apply();
                loadPortalUrl();
            }
        });

        btnRetryOffline.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                loadPortalUrl();
            }
        });

        btnChangeUrlOffline.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                showServerUrlDialog();
            }
        });
    }

    private void showOfflineScreen() {
        progressBar.setVisibility(View.GONE);
        webView.setVisibility(View.GONE);
        layoutOffline.setVisibility(View.VISIBLE);
    }

    private void loadPortalUrl() {
        String targetUrl;
        if (isUsingBuiltinMode()) {
            targetUrl = DEFAULT_BUILTIN_URL;
        } else if (isUsingLiveMode()) {
            targetUrl = isNetworkAvailable() ? DEFAULT_LIVE_URL : DEFAULT_BUILTIN_URL;
        } else {
            String saved = prefs.getString(KEY_SERVER_URL, LIVE_MODE);
            targetUrl = (saved == null || saved.trim().isEmpty()) ? DEFAULT_LIVE_URL : saved.trim();
        }
        webView.getSettings().setCacheMode(
            isNetworkAvailable() ? WebSettings.LOAD_DEFAULT : WebSettings.LOAD_CACHE_ELSE_NETWORK
        );
        layoutOffline.setVisibility(View.GONE);
        webView.setVisibility(View.VISIBLE);
        webView.loadUrl(targetUrl);
    }

    private boolean isNetworkAvailable() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return false;
        NetworkInfo netInfo = cm.getActiveNetworkInfo();
        return netInfo != null && netInfo.isConnected();
    }

    private void showServerUrlDialog() {
        final EditText input = new EditText(this);
        input.setSingleLine(true);
        if (isUsingBuiltinMode()) {
            input.setText("");
            input.setHint("খালি রাখলে বিল্ট-ইন অফিশিয়াল অ্যাপ চলবে");
        } else {
            String saved = prefs.getString(KEY_SERVER_URL, "");
            input.setText(saved);
            input.setSelection(input.getText().length());
        }

        new AlertDialog.Builder(this)
            .setTitle("BHS APP সংযোগ সেটিংস")
            .setMessage("লাইভ ক্লাউড অ্যাপ (প্রস্তাবিত), বিল্ট-ইন অফলাইন মোড, অথবা কাস্টম সার্ভার ঠিকানা দিন:")
            .setView(input)
            .setPositiveButton("সংরক্ষণ ও চালু করুন", new DialogInterface.OnClickListener() {
                @Override
                public void onClick(DialogInterface dialog, int which) {
                    String val = input.getText().toString().trim();
                    if (val.isEmpty() || LIVE_MODE.equalsIgnoreCase(val)) {
                        prefs.edit().putString(KEY_SERVER_URL, LIVE_MODE).apply();
                    } else if (BUILTIN_MODE.equalsIgnoreCase(val)) {
                        prefs.edit().putString(KEY_SERVER_URL, BUILTIN_MODE).apply();
                    } else {
                        if (!val.startsWith("http://") && !val.startsWith("https://")) {
                            val = "https://" + val;
                        }
                        prefs.edit().putString(KEY_SERVER_URL, val).apply();
                    }
                    loadPortalUrl();
                }
            })
            .setNeutralButton("লাইভ ক্লাউড অ্যাপ", new DialogInterface.OnClickListener() {
                @Override
                public void onClick(DialogInterface dialog, int which) {
                    prefs.edit().putString(KEY_SERVER_URL, LIVE_MODE).apply();
                    loadPortalUrl();
                }
            })
            .setNegativeButton("বাতিল", null)
            .show();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_RESULT_CODE) {
            if (fileUploadCallback != null) {
                Uri[] results = null;
                if (resultCode == RESULT_OK && data != null) {
                    String dataString = data.getDataString();
                    if (dataString != null) {
                        results = new Uri[]{Uri.parse(dataString)};
                    }
                }
                fileUploadCallback.onReceiveValue(results);
                fileUploadCallback = null;
            }
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    protected void onPause() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            CookieManager.getInstance().flush();
        }
        super.onPause();
    }

    @Override
    public void onBackPressed() {
        if (webView.getVisibility() == View.VISIBLE && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        long now = System.currentTimeMillis();
        if (now - lastBackPressAt < 2000L) {
            super.onBackPressed();
        } else {
            lastBackPressAt = now;
            Toast.makeText(this, "BHS APP থেকে বের হতে আবার ব্যাক চাপুন", Toast.LENGTH_SHORT).show();
        }
    }
}
