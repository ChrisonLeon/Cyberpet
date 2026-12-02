package io.cyberpet;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.inputmethodservice.InputMethodService;
import android.os.Build;
import android.text.InputType;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.LinearLayout;
import java.util.Locale;

public final class PetKeyboard extends InputMethodService {
    private static final String[] LETTERS={"QWERTYUIOP","ASDFGHJKL","ZXCVBNM"};
    private static final String[] SYMBOLS={"1234567890","@#$%&*-+(","!?:;,.')/","~`^_=[]{\\}"};
    private static final String[] SYMBOL_CODES={"", "Digit2 Digit3 Digit4 Digit5 Digit7 Digit8 Minus Equal Digit9",
        "Digit1 Slash Semicolon Semicolon Comma Period Quote Digit0 Slash", "Backquote Backquote Digit6 Minus Equal BracketLeft BracketRight BracketLeft Backslash BracketRight"};
    private LinearLayout keyboard;
    private boolean symbols,shift,caps;
    private long lastShift;
    private PetState.Focus editor=PetState.Focus.UNAVAILABLE;

    static boolean passwordType(int type) {
        int group=type&InputType.TYPE_MASK_CLASS;
        int variation=type&InputType.TYPE_MASK_VARIATION;
        if (group==InputType.TYPE_CLASS_NUMBER) return variation==InputType.TYPE_NUMBER_VARIATION_PASSWORD;
        return group==InputType.TYPE_CLASS_TEXT && (variation==InputType.TYPE_TEXT_VARIATION_PASSWORD ||
            variation==InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD || variation==InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD);
    }
    private static PetState.Focus classify(EditorInfo info) {
        if (info==null || (info.inputType&InputType.TYPE_MASK_CLASS)==InputType.TYPE_NULL) return PetState.Focus.UNKNOWN;
        if (passwordType(info.inputType)) return PetState.Focus.PRIVATE;
        if ((info.imeOptions&EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING)!=0) return PetState.Focus.RESTRICTED;
        return PetState.Focus.SAFE;
    }
    @Override public void onStartInput(EditorInfo info,boolean restarting) {
        super.onStartInput(info,restarting);
        editor=classify(info);
        PetState.ime(editor);
        if (!restarting) {
            symbols=(info!=null && ((info.inputType&InputType.TYPE_MASK_CLASS)==InputType.TYPE_CLASS_NUMBER ||
                (info.inputType&InputType.TYPE_MASK_CLASS)==InputType.TYPE_CLASS_PHONE));
            shift=false;
            caps=false;
        }
    }
    @Override public void onStartInputView(EditorInfo editorInfo,boolean restarting) {
        super.onStartInputView(editorInfo,restarting);
        editor=classify(editorInfo);
        PetState.ime(editor);
        draw();
    }
    @Override public void onFinishInput() {
        editor=PetState.Focus.UNAVAILABLE;
        PetState.ime(editor);
        super.onFinishInput();
    }
    @Override public void onDestroy() {
        PetState.ime(PetState.Focus.UNAVAILABLE);
        super.onDestroy();
    }
    @Override public boolean onEvaluateFullscreenMode() { return false; }
    @Override public View onCreateInputView() {
        keyboard=new LinearLayout(this);
        keyboard.setOrientation(LinearLayout.VERTICAL);
        keyboard.setPadding(dp(4),dp(4),dp(4),dp(6));
        keyboard.setBackgroundColor(0xFF221C2C);
        draw();
        return keyboard;
    }
    private int dp(float value) { return Math.round(value*getResources().getDisplayMetrics().density); }
    private void button(LinearLayout row,String label,float weight,Runnable action) {
        Button button=new Button(this,null,android.R.attr.borderlessButtonStyle);
        button.setAllCaps(false);
        button.setText(label);
        button.setTextSize(label.length()>3?12:17);
        button.setTextColor(Color.WHITE);
        button.setMinWidth(0);
        button.setMinimumWidth(0);
        button.setPadding(0,0,0,0);
        button.setBackgroundTintList(ColorStateList.valueOf(0xFF504168));
        button.setBackgroundResource(android.R.drawable.btn_default);
        button.setOnClickListener(view->action.run());
        row.addView(button,new LinearLayout.LayoutParams(0,dp(42),weight));
    }
    private LinearLayout row() {
        LinearLayout row=new LinearLayout(this);
        keyboard.addView(row,new LinearLayout.LayoutParams(-1,-2));
        return row;
    }
    private void draw() {
        if (keyboard==null) return;
        keyboard.removeAllViews();
        String[] rows=symbols?SYMBOLS:LETTERS;
        for (int i=0;i<rows.length;i++) {
            LinearLayout row=row();
            if (!symbols && i==2) button(row,caps?"⇪":shift?"⬆":"⇧",1.25f,this::toggleShift);
            for (int j=0;j<rows[i].length();j++) {
                final char key=rows[i].charAt(j);
                String character=String.valueOf(key);
                String code=!symbols?"Key"+key:i==0?"Digit"+key:SYMBOL_CODES[i].split(" ")[j];
                String label=symbols||shift||caps?character:character.toLowerCase(Locale.ROOT);
                button(row,label,1,()->type(label,code));
            }
            if (!symbols && i==2) button(row,"⌫",1.25f,this::backspace);
        }
        LinearLayout actions=row();
        button(actions,symbols?"ABC":"123",1.3f,()->{symbols=!symbols;draw();});
        button(actions,"🌐",1,()->{
            if (Build.VERSION.SDK_INT>=28 && switchToNextInputMethod(false)) return;
            ((InputMethodManager)getSystemService(Context.INPUT_METHOD_SERVICE)).showInputMethodPicker();
        });
        button(actions,"空格",4,()->type(" ","Space"));
        if (symbols) button(actions,"⌫",1,this::backspace);
        button(actions,"↵",1.3f,this::enter);
    }

    private void toggleShift() {
        PetState.key("ShiftLeft",true);
        long time=android.os.SystemClock.uptimeMillis();
        if (caps) {caps=false;shift=false;}
        else if (shift && time-lastShift<390) {caps=true;shift=false;}
        else shift=!shift;
        lastShift=time;
        draw();
    }
    private void type(String text,String code) {
        InputConnection connection=getCurrentInputConnection();
        boolean feedback=editor==PetState.Focus.SAFE;
        if (connection!=null && connection.commitText(text,1) && feedback) PetState.key(code,true);
        if (shift && !caps) {shift=false;draw();}
    }
    private void backspace() {
        InputConnection connection=getCurrentInputConnection();
        boolean feedback=editor==PetState.Focus.SAFE;
        if (connection!=null && (connection.deleteSurroundingTextInCodePoints(1,0)||connection.deleteSurroundingText(1,0)) && feedback)
            PetState.key("Backspace",true);
    }
    private void enter() {
        InputConnection connection=getCurrentInputConnection();
        boolean feedback=editor==PetState.Focus.SAFE;
        if (connection!=null && (sendDefaultEditorAction(true)||connection.commitText("\n",1)) && feedback) PetState.key("Enter",true);
    }
}
