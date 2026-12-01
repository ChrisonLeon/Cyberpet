package io.cyberpet;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import javax.net.ssl.HttpsURLConnection;

final class InstallStats {
    private static final String ENDPOINT="https://wechat.chrison.cn/cyberpet-install.php";
    private static final String KEY="installStats";

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("cyberpet",Context.MODE_PRIVATE);
    }

    static String state(Context context) { return prefs(context).getString(KEY,"new"); }

    static void record(Context context) {
        Context application=context.getApplicationContext();
        if (!state(application).equals("new")) return;
        if (!prefs(application).edit().putString(KEY,"attempted").commit()) return;
        PetState.broadcast(PetState.json("type","stats","state","attempted"));

        String version;
        try { version=application.getPackageManager().getPackageInfo(application.getPackageName(),0).versionName; }
        catch (android.content.pm.PackageManager.NameNotFoundException error) { version=null; }
        String payload=PetState.json("installationId",UUID.randomUUID().toString(),"platform","android","version",version).toString();
        new Thread(()->{
            String result=submit(payload)?"sent":"failed";
            new Handler(Looper.getMainLooper()).post(()->{
                prefs(application).edit().putString(KEY,result).apply();
                PetState.broadcast(PetState.json("type","stats","state",result));
            });
        },"Cyberpet install registration").start();
    }

    private static boolean submit(String payload) {
        HttpsURLConnection connection=null;
        try {
            byte[] data=payload.getBytes(StandardCharsets.UTF_8);
            connection=(HttpsURLConnection)new URL(ENDPOINT).openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(7000);
            connection.setReadTimeout(7000);
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type","application/json");
            connection.setFixedLengthStreamingMode(data.length);
            try (OutputStream output=connection.getOutputStream()) { output.write(data); }
            return connection.getResponseCode()==204;
        } catch (Exception ignored) {
            return false;
        } finally {
            if (connection!=null) connection.disconnect();
        }
    }
}
