package io.cyberpet;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.ActivityNotFoundException;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsets.Type;
import android.view.inputmethod.InputMethodManager;
import android.webkit.MimeTypeMap;
import android.widget.FrameLayout;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

public final class MainActivity extends Activity implements PetWeb.Host {
    private static final int OVERLAY_PERMISSION=1, AVATAR=2, AUDIO=3, NOTIFICATIONS=4;
    private PetWeb web;
    private UpdateCheck updates;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        FrameLayout root=new FrameLayout(this);
        root.setBackgroundColor(0xFF16151D);
        web=new PetWeb(this,this,false);
        updates=new UpdateCheck(this,web);
        root.addView(web,new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT));
        root.setOnApplyWindowInsetsListener((view,insets)->{
            if (Build.VERSION.SDK_INT>=30) {
                var padding=insets.getInsets(Type.systemBars() | Type.displayCutout() | Type.ime());
                view.setPadding(padding.left,padding.top,padding.right,padding.bottom);
            } else view.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());
            return Build.VERSION.SDK_INT>=30?WindowInsets.CONSUMED:insets.consumeSystemWindowInsets();
        });
        setContentView(root);
        PetState.attach(web);
        InstallStats.record(this,false);
    }
    @Override public void onDestroy() {
        if (web!=null) {
            ((ViewGroup)web.getParent()).removeView(web);
            web.dispose();
        }
        super.onDestroy();
    }

    @Override public void action(String name,double x,double y) {
        switch (name) {
            case "overlay" -> {
                if (PetState.overlay!=null) stopService(new Intent(this,PetOverlay.class));
                else if (!Settings.canDrawOverlays(this)) startActivityForResult(
                    new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,Uri.parse("package:"+getPackageName())),OVERLAY_PERMISSION);
                else startPet();
            }
            case "global" -> new AlertDialog.Builder(this).setTitle("外接键盘与密码框识别")
                .setMessage("开启 Cyberpet 辅助功能后，悬浮桌宠可以响应外接键盘，并根据当前焦点是否为密码框遮住键盘。应用只查询焦点与密码框标记，不读取输入框文本。")
                .setPositiveButton("打开辅助功能设置",(dialog,which)->startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)))
                .setNegativeButton("取消",null).show();
            case "quit" -> {
                stopService(new Intent(this,PetOverlay.class));
                finishAndRemoveTask();
            }
            case "douyin" -> {
                try { startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://v.douyin.com/TynhJBIGu9k/"))); }
                catch (ActivityNotFoundException ignored) {
                    web.event(PetState.json("type","notice","text","当前设备没有可打开抖音链接的应用。"));
                }
            }
            case "retryStats" -> InstallStats.record(this,true);
            case "checkUpdate" -> updates.check();
            case "downloadUpdate" -> updates.open();
            case "imeSettings" -> startActivity(new Intent(Settings.ACTION_INPUT_METHOD_SETTINGS));
            case "imePicker" -> ((InputMethodManager)getSystemService(Context.INPUT_METHOD_SERVICE)).showInputMethodPicker();
            default -> {}
        }
    }

    private void startPet() {
        if (Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED &&
            !getPreferences(MODE_PRIVATE).getBoolean("notificationsAsked",false)) {
            getPreferences(MODE_PRIVATE).edit().putBoolean("notificationsAsked",true).apply();
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},NOTIFICATIONS);
            return;
        }
        startForegroundService(new Intent(this,PetOverlay.class));
    }

    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results) {
        super.onRequestPermissionsResult(code,permissions,results);
        if (code==NOTIFICATIONS && Settings.canDrawOverlays(this)) startPet();
    }
    @Override public void pick(String kind) {
        if (!kind.equals("avatar") && !kind.equals("audio")) return;
        Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
        startActivityForResult(intent.setType(kind.equals("avatar")?"image/*":"audio/*"),kind.equals("avatar")?AVATAR:AUDIO);
    }
    @Override protected void onActivityResult(int request,int result,Intent data) {
        super.onActivityResult(request,result,data);
        if (request==OVERLAY_PERMISSION) {
            if (Settings.canDrawOverlays(this)) startPet();
            else web.event(PetState.json("type","notice","text","允许悬浮窗权限后即可显示桌宠。"));
            return;
        }
        if (result!=RESULT_OK || data==null || data.getData()==null || (request!=AVATAR && request!=AUDIO)) return;
        Uri uri=data.getData();
        String kind=request==AVATAR?"avatar":"audio";
        new Thread(()->importFile(uri,kind)).start();
    }

    private void importFile(Uri source,String kind) {
        final Set<String> allowed=kind.equals("avatar")?PetState.IMAGES:PetState.AUDIO;
        File target=null;
        try {
            String name="导入文件";
            try (Cursor cursor=getContentResolver().query(source,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null)) {
                if (cursor!=null && cursor.moveToFirst() && cursor.getString(0)!=null) name=cursor.getString(0);
            }
            String ext=name.lastIndexOf('.')<0?"":name.substring(name.lastIndexOf('.')+1).toLowerCase(Locale.ROOT);
            if (!allowed.contains(ext)) ext=MimeTypeMap.getSingleton().getExtensionFromMimeType(getContentResolver().getType(source));
            if (ext==null || !allowed.contains(ext)) throw new IOException("unsupported");
            String id=UUID.randomUUID()+"."+ext;
            target=PetState.asset(this,id);
            File folder=target.getParentFile();
            if (!folder.isDirectory() && !folder.mkdirs() && !folder.isDirectory()) throw new IOException("folder");
            try (InputStream input=getContentResolver().openInputStream(source); FileOutputStream output=new FileOutputStream(target)) {
                if (input==null) throw new IOException("open");
                byte[] buffer=new byte[16384];
                int read,total=0;
                while ((read=input.read(buffer))!=-1) {
                    total+=read;
                    if (total>20*1024*1024) throw new IOException("limit");
                    output.write(buffer,0,read);
                }
                if (total==0) throw new IOException("empty");
            }
            JSONObject change=PetState.json(kind,PetState.json("id",id,"name",name.substring(0,Math.min(name.length(),180))));
            runOnUiThread(()->PetState.patch(this,change,true));
        } catch (Exception error) {
            if (target!=null) target.delete();
            runOnUiThread(()->{
                if (!isDestroyed()) web.event(PetState.json("type","notice","text","无法导入。请选择受支持且不超过 20 MB 的媒体文件。"));
            });
        }
    }
}
