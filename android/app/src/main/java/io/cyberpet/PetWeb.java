package io.cyberpet;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Color;
import android.net.Uri;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import org.json.JSONObject;
import org.json.JSONException;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.util.Set;

final class PetWeb extends WebView {
    interface Host {
        void action(String name, double x, double y);
        default void pick(String kind) {}
    }

    private static final String DOMAIN = "cyberpet.local";
    private static final Set<String> STATIC = PetState.set("index.html","style.css","model.js","art.js","scene.js","mahjong-sample.js","key-audio.js","ui.js","assets/wechat-pay.jpg","assets/alipay.jpg");

    @SuppressLint({"SetJavaScriptEnabled","AddJavascriptInterface"})
    PetWeb(Context context, Host host, boolean overlay) {
        super(context);
        setBackgroundColor(overlay?Color.TRANSPARENT:Color.rgb(22,21,29));
        getSettings().setJavaScriptEnabled(true);
        getSettings().setAllowFileAccess(false);
        getSettings().setAllowContentAccess(false);
        getSettings().setMediaPlaybackRequiresUserGesture(false);
        getSettings().setBuiltInZoomControls(false);
        setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) { return true; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri=request.getUrl();
                String path=uri.getPath();
                if (!"https".equals(uri.getScheme()) || !DOMAIN.equals(uri.getHost()) || path==null ||
                        !"GET".equals(request.getMethod())) return missing();
                try {
                    if (path.startsWith("/app/")) {
                        String name=path.substring(5);
                        if (!STATIC.contains(name)) return missing();
                        String mime=name.endsWith(".js")?"application/javascript":name.endsWith(".css")?"text/css":
                            name.endsWith(".jpg")?"image/jpeg":"text/html";
                        return new WebResourceResponse(mime,mime.equals("image/jpeg")?null:"UTF-8",context.getAssets().open(name));
                    }
                    if (path.startsWith("/media/")) {
                        String id=path.substring(7);
                        File file=PetState.asset(context,id);
                        if (file==null || !file.isFile()) return missing();
                        String ext=id.substring(id.lastIndexOf('.')+1);
                        String mime=switch(ext) {
                            case "apng" -> "image/png";
                            case "m4a" -> "audio/mp4";
                            case "opus" -> "audio/ogg";
                            default -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                        };
                        if (mime==null) return missing();
                        return new WebResourceResponse(mime,null,new FileInputStream(file));
                    }
                } catch (IOException ignored) {}
                return missing();
            }
        });
        addJavascriptInterface(new Object() {
            @JavascriptInterface public String getSettings() { return PetState.snapshot(context).toString(); }
            @JavascriptInterface public void patchSettings(String source) {
                if (source.length()>4096) return;
                post(()->{
                    try { PetState.patch(context,new JSONObject(source),false); }
                    catch (JSONException ignored) {}
                });
            }
            @JavascriptInterface public void action(String name,double x,double y) { post(()->host.action(name,x,y)); }
            @JavascriptInterface public void pickMedia(String kind) { post(()->host.pick(kind)); }
        },"CyberAndroid");
        loadUrl("https://"+DOMAIN+"/app/index.html"+(overlay?"?overlay=1":""));
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain","UTF-8",404,"Not found",java.util.Collections.emptyMap(),new java.io.ByteArrayInputStream(new byte[0]));
    }

    void event(JSONObject event) {
        evaluateJavascript("window.receiveCyberpet && window.receiveCyberpet("+event+")",null);
    }
    void dispose() {
        PetState.detach(this);
        removeJavascriptInterface("CyberAndroid");
        destroy();
    }
}
