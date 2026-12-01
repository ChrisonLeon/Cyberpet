package io.cyberpet;

import android.accessibilityservice.AccessibilityService;
import android.view.KeyEvent;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

public final class PetAccessibility extends AccessibilityService {
    @Override protected void onServiceConnected() { PetState.access(focus()); }
    @Override public void onAccessibilityEvent(AccessibilityEvent event) { PetState.access(focus()); }
    @Override public void onInterrupt() { PetState.access(PetState.Focus.UNKNOWN); }
    @Override public boolean onUnbind(android.content.Intent intent) {
        PetState.access(PetState.Focus.UNAVAILABLE);
        return super.onUnbind(intent);
    }
    @Override public void onDestroy() {
        PetState.access(PetState.Focus.UNAVAILABLE);
        super.onDestroy();
    }

    private PetState.Focus focus() {
        AccessibilityNodeInfo root=null,node=null;
        try {
            root=getRootInActiveWindow();
            if (root==null) return PetState.Focus.UNKNOWN;
            node=root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
            if (node==null || !node.refresh() || !node.isFocused()) return PetState.Focus.UNKNOWN;
            if (node.isPassword() || PetKeyboard.passwordType(node.getInputType())) return PetState.Focus.PRIVATE;
            if (node.isEditable() && node.getInputType()==0) return PetState.Focus.UNKNOWN;
            return PetState.Focus.SAFE;
        } catch (RuntimeException error) {
            return PetState.Focus.UNKNOWN;
        } finally {
            if (node!=null) node.recycle();
            if (root!=null) root.recycle();
        }
    }
    @Override protected boolean onKeyEvent(KeyEvent event) {
        if (PetState.overlay!=null && event.getAction()==KeyEvent.ACTION_DOWN && event.getRepeatCount()==0) {
            PetState.access(focus());
            PetState.key(PetState.keyCode(event),false);
        }
        return false;
    }
}
