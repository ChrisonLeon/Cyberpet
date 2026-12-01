package io.cyberpet;

import android.content.Context;
import android.content.SharedPreferences;
import android.view.KeyEvent;
import org.json.JSONObject;
import org.json.JSONException;
import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

final class PetState {
    enum Focus { UNAVAILABLE, UNKNOWN, SAFE, PRIVATE }
    private static volatile Focus ime = Focus.UNAVAILABLE;
    private static volatile Focus access = Focus.UNAVAILABLE;
    private static final List<PetWeb> views = new ArrayList<>();
    static volatile PetOverlay overlay;
    static final Pattern ASSET = Pattern.compile("[a-f0-9-]{36}\\.(png|apng|gif|webp|jpg|jpeg|avif|mp3|wav|ogg|m4a|aac|flac|opus)");
    private static final Set<String> SETTINGS = set("pet","gear","scale","orientation","headScale","avatarOutline","headLocked","headX","headY",
        "accessory","avatar","audio","message","keySound","keyVolume","muted","privacy");
    private static final Set<String> PETS = set("black","white","orange","calico","guinea");
    private static final String[] HEAD_FIELDS = {"avatar","headScale","avatarOutline","headLocked","headX","headY"};
    static final Set<String> IMAGES = set("png","apng","gif","webp","jpg","jpeg","avif");
    static final Set<String> AUDIO = set("mp3","wav","ogg","m4a","aac","flac","opus");

    static Set<String> set(String... values) { return new HashSet<>(Arrays.asList(values)); }

    static JSONObject json(Object... entries) {
        JSONObject result = new JSONObject();
        try {
            for (int i=0;i<entries.length;i+=2) result.put((String) entries[i], entries[i+1]);
        } catch (JSONException error) { throw new IllegalArgumentException(error); }
        return result;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("cyberpet", Context.MODE_PRIVATE);
    }

    static JSONObject settings(Context context) {
        try { return new JSONObject(prefs(context).getString("settings", "{}")); }
        catch (JSONException ignored) { return new JSONObject(); }
    }

    static File asset(Context context, String id) {
        if (!ASSET.matcher(id).matches()) return null;
        return new File(new File(context.getFilesDir(),"media"),id);
    }

    static void patch(Context context, JSONObject changes, boolean importing) {
        JSONObject current = settings(context);
        JSONObject previousAvatar = current.optJSONObject("avatar"), previousAudio = current.optJSONObject("audio");
        String pet=current.optString("pet","black");
        String selected=changes.optString("pet",pet);
        if (!PETS.contains(selected)) selected=pet;
        JSONObject heads=current.optJSONObject("heads");
        if (heads==null) heads=new JSONObject();
        if (!selected.equals(pet)) {
            put(heads,pet,head(current));
            JSONObject next=head(heads.optJSONObject(selected));
            for (String field : HEAD_FIELDS) put(current,field,next.opt(field));
        }
        boolean canMove = !current.optBoolean("headLocked",true);
        for (String name : SETTINGS) {
            if (!changes.has(name)) continue;
            Object value = name.equals("pet")?selected:changes.opt(name);
            if ((name.equals("avatar") || name.equals("audio")) && value != JSONObject.NULL && !importing) continue;
            if ((name.equals("headX") || name.equals("headY")) && !canMove) continue;
            put(current,name,value);
        }
        put(heads,selected,head(current));
        put(current,"heads",heads);
        prefs(context).edit().putString("settings",current.toString()).apply();
        removeUnused(context,previousAvatar,current);
        removeUnused(context,previousAudio,current);
        broadcast(json("type","settings","settings",current));
        if (overlay!=null) overlay.resize();
    }

    private static void put(JSONObject destination,String key,Object value) {
        try { destination.put(key,value); } catch (JSONException ignored) {}
    }
    private static JSONObject head(JSONObject source) {
        if (source==null) source=new JSONObject();
        return json("avatar",source.optJSONObject("avatar")==null?JSONObject.NULL:source.optJSONObject("avatar"),
            "headScale",source.optInt("headScale",100),"avatarOutline",source.optDouble("avatarOutline",4),"headLocked",source.optBoolean("headLocked",true),
            "headX",source.optDouble("headX",0),"headY",source.optDouble("headY",0));
    }
    private static void removeUnused(Context context, JSONObject previous, JSONObject current) {
        if (previous==null) return;
        String id=previous.optString("id");
        for (String field : Arrays.asList("avatar","audio")) {
            JSONObject value=current.optJSONObject(field);
            if (value!=null && id.equals(value.optString("id"))) return;
        }
        JSONObject heads=current.optJSONObject("heads");
        for (String animal : PETS) {
            JSONObject profile=heads.optJSONObject(animal);
            JSONObject avatar=profile==null?null:profile.optJSONObject("avatar");
            if (avatar!=null && id.equals(avatar.optString("id"))) return;
        }
        File file=asset(context,id);
        if (file!=null) file.delete();
    }

    private static boolean hidden() {
        return access==Focus.PRIVATE || ime==Focus.PRIVATE ||
            access==Focus.UNKNOWN && ime!=Focus.SAFE ||
            ime==Focus.UNKNOWN && access!=Focus.SAFE;
    }
    private static String mode() { return access==Focus.UNAVAILABLE?"android":"androidGlobal"; }
    static JSONObject snapshot(Context context) {
        return json("settings",settings(context),"mode",mode(),"floating",overlay!=null,"privacy",hidden(),"stats",InstallStats.state(context),"statsProblem",InstallStats.failure(context),"version",UpdateCheck.version(context));
    }
    static void attach(PetWeb view) { if (!views.contains(view)) views.add(view); }
    static void detach(PetWeb view) { views.remove(view); }
    static void broadcast(JSONObject event) { for (PetWeb view : new ArrayList<>(views)) view.event(event); }
    static void system() { broadcast(json("type","system","mode",mode(),"floating",overlay!=null)); }
    static void ime(Focus value) {
        boolean before=hidden();
        ime=value;
        if (before!=hidden()) broadcast(json("type","privacy","active",hidden()));
    }
    static void access(Focus value) {
        boolean available=access!=Focus.UNAVAILABLE;
        boolean before=hidden();
        access=value;
        if (before!=hidden()) broadcast(json("type","privacy","active",hidden()));
        if (available!=(access!=Focus.UNAVAILABLE)) system();
    }
    static void key(String code, boolean soft) {
        if (code==null || hidden() || (soft ? ime!=Focus.SAFE : access!=Focus.SAFE)) return;
        if (overlay!=null && !settings(overlay).optBoolean("privacy",false)) overlay.web.event(json("type","key","code",code));
    }
    static String keyCode(KeyEvent event) {
        int code=event.getKeyCode();
        if (event.isCtrlPressed() || event.isAltPressed() || event.isMetaPressed()) return null;
        if (code>=KeyEvent.KEYCODE_A && code<=KeyEvent.KEYCODE_Z) return "Key"+(char)('A'+code-KeyEvent.KEYCODE_A);
        if (code>=KeyEvent.KEYCODE_0 && code<=KeyEvent.KEYCODE_9) return "Digit"+(code-KeyEvent.KEYCODE_0);
        if (code>=KeyEvent.KEYCODE_F1 && code<=KeyEvent.KEYCODE_F12) return "F"+(code-KeyEvent.KEYCODE_F1+1);
        if (code>=KeyEvent.KEYCODE_NUMPAD_0 && code<=KeyEvent.KEYCODE_NUMPAD_9) return "Numpad"+(code-KeyEvent.KEYCODE_NUMPAD_0);
        return switch (code) {
            case KeyEvent.KEYCODE_ENTER -> "Enter";
            case KeyEvent.KEYCODE_NUMPAD_ENTER -> "NumpadEnter";
            case KeyEvent.KEYCODE_SPACE -> "Space";
            case KeyEvent.KEYCODE_TAB -> "Tab";
            case KeyEvent.KEYCODE_DEL -> "Backspace";
            case KeyEvent.KEYCODE_FORWARD_DEL -> "Delete";
            case KeyEvent.KEYCODE_ESCAPE -> "Escape";
            case KeyEvent.KEYCODE_DPAD_LEFT -> "ArrowLeft";
            case KeyEvent.KEYCODE_DPAD_RIGHT -> "ArrowRight";
            case KeyEvent.KEYCODE_DPAD_UP -> "ArrowUp";
            case KeyEvent.KEYCODE_DPAD_DOWN -> "ArrowDown";
            case KeyEvent.KEYCODE_INSERT -> "Insert";
            case KeyEvent.KEYCODE_MOVE_HOME -> "Home";
            case KeyEvent.KEYCODE_MOVE_END -> "End";
            case KeyEvent.KEYCODE_PAGE_UP -> "PageUp";
            case KeyEvent.KEYCODE_PAGE_DOWN -> "PageDown";
            case KeyEvent.KEYCODE_SYSRQ -> "PrintScreen";
            case KeyEvent.KEYCODE_SCROLL_LOCK -> "ScrollLock";
            case KeyEvent.KEYCODE_NUM_LOCK -> "NumLock";
            case KeyEvent.KEYCODE_BREAK -> "Pause";
            case KeyEvent.KEYCODE_NUMPAD_ADD -> "NumpadAdd";
            case KeyEvent.KEYCODE_NUMPAD_SUBTRACT -> "NumpadSubtract";
            case KeyEvent.KEYCODE_NUMPAD_MULTIPLY -> "NumpadMultiply";
            case KeyEvent.KEYCODE_NUMPAD_DIVIDE -> "NumpadDivide";
            case KeyEvent.KEYCODE_NUMPAD_DOT -> "NumpadDecimal";
            case KeyEvent.KEYCODE_SHIFT_LEFT -> "ShiftLeft";
            case KeyEvent.KEYCODE_SHIFT_RIGHT -> "ShiftRight";
            case KeyEvent.KEYCODE_CAPS_LOCK -> "CapsLock";
            case KeyEvent.KEYCODE_GRAVE -> "Backquote";
            case KeyEvent.KEYCODE_MINUS -> "Minus";
            case KeyEvent.KEYCODE_EQUALS -> "Equal";
            case KeyEvent.KEYCODE_LEFT_BRACKET -> "BracketLeft";
            case KeyEvent.KEYCODE_RIGHT_BRACKET -> "BracketRight";
            case KeyEvent.KEYCODE_BACKSLASH -> "Backslash";
            case KeyEvent.KEYCODE_SEMICOLON -> "Semicolon";
            case KeyEvent.KEYCODE_APOSTROPHE -> "Quote";
            case KeyEvent.KEYCODE_SLASH -> "Slash";
            case KeyEvent.KEYCODE_COMMA -> "Comma";
            case KeyEvent.KEYCODE_PERIOD -> "Period";
            default -> null;
        };
    }
}
