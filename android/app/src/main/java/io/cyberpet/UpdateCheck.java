package io.cyberpet;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;

final class UpdateCheck {
    private static final String RELEASES="https://github.com/ChrisonLeon/Cyberpet/releases";
    private static final String API="https://api.github.com/repos/ChrisonLeon/Cyberpet/releases/latest";
    private final MainActivity activity;
    private final PetWeb web;
    private boolean checking;
    private String download;

    UpdateCheck(MainActivity activity,PetWeb web) {
        this.activity=activity;
        this.web=web;
    }

    static String version(android.content.Context context) {
        try { return context.getPackageManager().getPackageInfo(context.getPackageName(),0).versionName; }
        catch (android.content.pm.PackageManager.NameNotFoundException error) { return ""; }
    }

    private static int[] parts(String value) {
        if (!value.matches("v?(?:0|[1-9][0-9]{0,8})(?:\\.(?:0|[1-9][0-9]{0,8})){2}")) return null;
        String[] strings=value.replaceFirst("^v","").split("\\.");
        return new int[]{Integer.parseInt(strings[0]),Integer.parseInt(strings[1]),Integer.parseInt(strings[2])};
    }

    private record Result(String state,String version,String target,boolean direct) {
        Result(String state) { this(state,"",null,false); }
    }

    private static Result find(String current) {
        HttpsURLConnection connection=null;
        try {
            connection=(HttpsURLConnection)new URL(API).openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(8000);
            connection.setReadTimeout(8000);
            connection.setRequestProperty("Accept","application/vnd.github+json");
            connection.setRequestProperty("User-Agent","Cyberpet/"+current);
            int code=connection.getResponseCode();
            if (code==404) return new Result("none");
            if (code!=200) return new Result("error");
            String body;
            try (InputStream source=connection.getInputStream(); ByteArrayOutputStream output=new ByteArrayOutputStream()) {
                byte[] buffer=new byte[8192];
                int count;
                while ((count=source.read(buffer))!=-1) {
                    if (output.size()+count>2*1024*1024) return new Result("error");
                    output.write(buffer,0,count);
                }
                body=new String(output.toByteArray(),StandardCharsets.UTF_8);
            }
            JSONObject release=new JSONObject(body);
            String tag=release.optString("tag_name");
            int[] available=parts(tag),installed=parts(current);
            if (available==null||installed==null||release.optBoolean("draft")||release.optBoolean("prerelease")) return new Result("none");
            boolean newer=false;
            for (int i=0;i<3;i++) {
                if (available[i]==installed[i]) continue;
                newer=available[i]>installed[i];
                break;
            }
            if (!newer) return new Result("latest");
            String version=tag.startsWith("v")?tag.substring(1):tag;
            JSONArray assets=release.optJSONArray("assets");
            String base="Cyberpet-"+version;
            for (String name : new String[]{base+"-android.apk",base+"-android-debug.apk"}) {
                for (int i=0;assets!=null&&i<assets.length();i++) {
                    JSONObject asset=assets.optJSONObject(i);
                    if (asset!=null&&name.equals(asset.optString("name"))&&!"starter".equals(asset.optString("state"))) {
                        return new Result("available",version,RELEASES+"/download/"+tag+"/"+name,true);
                    }
                }
            }
            return new Result("available",version,RELEASES+"/tag/"+tag,false);
        } catch (Exception ignored) {
            return new Result("error");
        } finally {
            if (connection!=null) connection.disconnect();
        }
    }

    void check() {
        if (checking) return;
        checking=true;
        download=null;
        report(new Result("checking"));
        String current=version(activity);
        new Thread(()->{
            Result result=find(current);
            activity.runOnUiThread(()->{
                if (activity.isDestroyed()) return;
                checking=false;
                download=result.target();
                report(result);
            });
        },"Cyberpet update check").start();
    }

    void open() {
        if (download==null) return;
        try { activity.startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(download))); }
        catch (ActivityNotFoundException ignored) { report(new Result("downloadError")); }
    }

    private void report(Result result) {
        web.event(PetState.json("type","update","update",PetState.json(
            "state",result.state(),"version",result.version(),"direct",result.direct())));
    }
}
