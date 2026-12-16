package com.studio.site;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.view.ViewGroup;
import android.os.Message;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.Toast;

public class MainActivity extends Activity {

    private static final String CHANNEL_ID = "studio_messages";
    private static final int FILE_CHOOSER_REQUEST = 1001;
    private static final int NOTIFY_PERMISSION_REQUEST = 1002;

    private WebView webView;
    private SharedPreferences prefs;
    private ValueCallback<Uri[]> filePathCallback;
    private boolean recoveryShown = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences("studio", MODE_PRIVATE);

        createNotificationChannel();
        askNotificationPermission();

        FrameLayout root = new FrameLayout(this);
        webView = new WebView(this);
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setSupportMultipleWindows(true);

        webView.setBackgroundColor(Color.WHITE);
        webView.addJavascriptInterface(new Bridge(), "AndroidApp");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(url);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request.getUrl().toString());
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                // если открылась не студия (неверный адрес) — предложим исправить адрес
                view.evaluateJavascript(
                        "(function(){try{return !!document.getElementById('app')}catch(e){return true}})()",
                        value -> {
                            if ("false".equals(value) || "null".equals(value)) {
                                showRecoveryDialog();
                            } else {
                                recoveryShown = false;
                            }
                        });
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request != null && request.isForMainFrame()) {
                    showRecoveryDialog();
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                Intent intent = params.createIntent();
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                try {
                    startActivityForResult(intent, FILE_CHOOSER_REQUEST);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    Toast.makeText(MainActivity.this, "Не удалось открыть выбор файла", Toast.LENGTH_SHORT).show();
                    return false;
                }
            }

            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                // window.open(): ссылку открываем в системном браузере, не ломая студию
                WebView temp = new WebView(MainActivity.this);
                temp.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                        String target = request.getUrl().toString();
                        String base = prefs.getString("url", "");
                        String baseHost = "";
                        try { baseHost = Uri.parse(base).getHost() == null ? "" : Uri.parse(base).getHost(); } catch (Exception ignored) {}
                        String host = request.getUrl().getHost();
                        if (host != null && host.equals(baseHost)) {
                            runOnUiThread(() -> webView.loadUrl(target));
                        } else {
                            openExternal(target);
                        }
                        return true;
                    }
                });
                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(temp);
                resultMsg.sendToTarget();
                return true;
            }
        });

        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> openExternal(url));

        root.addView(webView);

        // нижнюю панель вкладок больше ничего не перекрывает:
        // настройки сервера доступны из студии (Ещё → Сменить адрес) и из диалога восстановления
        setContentView(root);

        String url = prefs.getString("url", "");
        if (url.isEmpty()) {
            showServerDialog();
        } else {
            webView.loadUrl(url);
        }
    }

    private boolean handleUrl(String url) {
        if (url == null) return false;
        String base = prefs.getString("url", "");
        String baseHost = "";
        try {
            baseHost = Uri.parse(base).getHost() == null ? "" : Uri.parse(base).getHost();
        } catch (Exception ignored) {}

        // вложения открываем во внешнем браузере — так работает скачивание
        if (url.contains("/api/admin/files/") || url.contains("/download/")
                || url.startsWith("mailto:") || url.startsWith("tel:")) {
            openExternal(url);
            return true;
        }
        String host = "";
        try { host = Uri.parse(url).getHost(); } catch (Exception ignored) {}
        if (host != null && !host.isEmpty() && !host.equals(baseHost)) {
            openExternal(url);
            return true;
        }
        return false;
    }

    private void openExternal(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Exception ignored) {
            Toast.makeText(this, "Нет приложения для этой ссылки", Toast.LENGTH_SHORT).show();
        }
    }

    private void showRecoveryDialog() {
        if (isFinishing() || recoveryShown) return;
        recoveryShown = true;
        new AlertDialog.Builder(this)
                .setTitle("Не удалось открыть студию")
                .setMessage("Похоже, адрес сервера указан неверно или сервис ещё просыпается.\n\n"
                        + "Адрес обычно выглядит так: https://ваш-сайт.onrender.com")
                .setPositiveButton("Изменить адрес", (d, w) -> showServerDialog())
                .setNegativeButton("Обновить", (d, w) -> {
                    recoveryShown = false;
                    webView.reload();
                })
                .setCancelable(false)
                .show();
    }

    private void showServerDialog() {
        recoveryShown = false;
        final EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setHint("https://my-site.onrender.com");
        input.setText(prefs.getString("url", ""));
        input.setSelectAllOnFocus(true);

        AlertDialog.Builder builder = new AlertDialog.Builder(this)
                .setTitle("Адрес вашей студии")
                .setMessage("Введите адрес сервера, где работает сайт. Например: https://my-site.onrender.com")
                .setView(input)
                .setPositiveButton("Сохранить", (d, w) -> {
                    String url = normalize(input.getText().toString());
                    if (url.isEmpty()) {
                        Toast.makeText(this, "Адрес не может быть пустым", Toast.LENGTH_SHORT).show();
                        return;
                    }
                    prefs.edit().putString("url", url).apply();
                    recoveryShown = false;
                    webView.loadUrl(url);
                })
                .setNegativeButton("Отмена", null);

        if (webView.getUrl() != null) {
            builder.setNeutralButton("Обновить", (d, w) -> webView.reload());
        }
        builder.show();
    }

    /**
     * Приводит адрес к виду «.../admin/»: приложение открывает студию,
     * даже если пользователь ввёл только домен.
     */
    private String normalize(String raw) {
        String url = raw == null ? "" : raw.trim();
        if (url.isEmpty()) return "";
        if (!url.startsWith("http://") && !url.startsWith("https://")) {
            url = "https://" + url;
        }
        Uri parsed = Uri.parse(url);
        String path = parsed.getPath();
        if (path == null || path.isEmpty() || path.equals("/")) {
            url = url.replaceAll("/+$", "") + "/admin/";
        } else if (path.endsWith("/admin")) {
            url = url + "/";
        }
        return url;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQUEST) {
            if (filePathCallback == null) return;
            Uri[] result = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            filePathCallback.onReceiveValue(result);
            filePathCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    /* ---------------- уведомления ---------------- */

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID, "Сообщения сайта", NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("Новые сообщения и события с вашего сайта");
            channel.enableVibration(true);
            nm.createNotificationChannel(channel);
        }
    }

    private void askNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, NOTIFY_PERMISSION_REQUEST);
            }
        }
    }

    @SuppressWarnings("deprecation")
    private void postNotification(String title, String body) {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        Intent intent = new Intent(this, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getActivity(this, 0, intent, flags);

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);

        builder.setContentTitle(title == null ? "Студия сайта" : title)
                .setContentText(body == null ? "" : body)
                .setStyle(new Notification.BigTextStyle().bigText(body == null ? "" : body))
                .setSmallIcon(android.R.drawable.ic_dialog_email)
                .setAutoCancel(true)
                .setContentIntent(pi)
                .setVibrate(new long[]{0, 90, 60, 90});

        int id = (int) (System.currentTimeMillis() % 100000);
        nm.notify(id, builder.build());
    }

    /* ---------------- мост в JavaScript ---------------- */

    public class Bridge {
        @JavascriptInterface
        public boolean isNative() {
            return true;
        }

        @JavascriptInterface
        public void notify(String title, String body) {
            runOnUiThread(() -> postNotification(title, body));
        }

        @JavascriptInterface
        public void requestNotifyPermission() {
            runOnUiThread(MainActivity.this::askNotificationPermission);
        }

        @JavascriptInterface
        public void openSettings() {
            runOnUiThread(MainActivity.this::showServerDialog);
        }

        @JavascriptInterface
        public String getServerUrl() {
            return prefs.getString("url", "");
        }

        @JavascriptInterface
        public void setServerUrl(String url) {
            final String normalized = normalize(url);
            if (normalized.isEmpty()) return;
            prefs.edit().putString("url", normalized).apply();
            runOnUiThread(() -> webView.loadUrl(normalized));
        }

        @JavascriptInterface
        public void openExternal(String url) {
            runOnUiThread(() -> MainActivity.this.openExternal(url));
        }

        @JavascriptInterface
        public void openUrl(String url) {
            runOnUiThread(() -> {
                if (url == null || url.isEmpty()) return;
                MainActivity.this.openExternal(url);
            });
        }

        @JavascriptInterface
        public void toast(String message) {
            runOnUiThread(() -> Toast.makeText(MainActivity.this, message, Toast.LENGTH_SHORT).show());
        }
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
