package io.cyberpet;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import java.io.OutputStream;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import javax.net.ssl.HttpsURLConnection;

final class InstallStats {
    private static final String ENDPOINT="https://wechat.chrison.cn/cyberpet-install.php";
    private static final String KEY="installStats";
    private static final String ID="installStatsId";
    private static final String FAILURE="installStatsFailure";
    private static boolean pending;

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("cyberpet",Context.MODE_PRIVATE);
    }

    static String state(Context context) { return prefs(context).getString(KEY,"new"); }
    static Object failure(Context context) {
        String problem=prefs(context).getString(FAILURE,"");
        return problem.matches("[1-5][0-9]{2}")?Integer.parseInt(problem):problem;
    }

    static void record(Context context,boolean retry) {
        Context application=context.getApplicationContext();
        String previous=state(application);
        if (pending) return;
        if (previous.equals("attempted")) {
            saveResult(application,"failed","interrupted");
            return;
        }
        if (!previous.equals(retry?"failed":"new")) return;
        String id=prefs(application).getString(ID,null);
        if (id==null) id=UUID.randomUUID().toString();
        if (!prefs(application).edit().putString(KEY,"attempted").putString(ID,id).remove(FAILURE).commit()) {
            PetState.broadcast(PetState.json("type","stats","state","failed","problem","local"));
            return;
        }
        pending=true;
        PetState.broadcast(PetState.json("type","stats","state","attempted"));

        String version=UpdateCheck.version(application);
        String payload=PetState.json("installationId",id,"platform","android","version",version).toString();
        new Thread(()->{
            String failure=submit(version,payload);
            new Handler(Looper.getMainLooper()).post(()->{
                pending=false;
                saveResult(application,failure.isEmpty()?"sent":"failed",failure);
            });
        },"Cyberpet install registration").start();
    }

    private static void saveResult(Context context,String state,String problem) {
        prefs(context).edit().putString(KEY,state).putString(FAILURE,problem).apply();
        PetState.broadcast(PetState.json("type","stats","state",state,"problem",failure(context)));
    }

    private static String submit(String version,String payload) {
        HttpsURLConnection connection=null;
        try {
            byte[] data=payload.getBytes(StandardCharsets.UTF_8);
            connection=(HttpsURLConnection)new URL(ENDPOINT).openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(12000);
            connection.setReadTimeout(12000);
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type","application/json");
            connection.setRequestProperty("User-Agent","Cyberpet/"+version);
            connection.setFixedLengthStreamingMode(data.length);
            try (OutputStream output=connection.getOutputStream()) { output.write(data); }
            int status=connection.getResponseCode();
            return status==204?"":Integer.toString(status);
        } catch (SocketTimeoutException ignored) {
            return "timeout";
        } catch (Exception ignored) {
            return "network";
        } finally {
            if (connection!=null) connection.disconnect();
        }
    }
}
