#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
#import <Carbon/Carbon.h>
#include <node_api.h>
#include <array>
#include <memory>
#include <unistd.h>

namespace {
constexpr std::array<const char*, 128> makeCodes() {
    std::array<const char*, 128> map{};
    map[0]="KeyA"; map[1]="KeyS"; map[2]="KeyD"; map[3]="KeyF"; map[4]="KeyH"; map[5]="KeyG";
    map[6]="KeyZ"; map[7]="KeyX"; map[8]="KeyC"; map[9]="KeyV"; map[10]="IntlBackslash"; map[11]="KeyB";
    map[12]="KeyQ"; map[13]="KeyW"; map[14]="KeyE"; map[15]="KeyR"; map[16]="KeyY"; map[17]="KeyT";
    map[18]="Digit1"; map[19]="Digit2"; map[20]="Digit3"; map[21]="Digit4"; map[22]="Digit6"; map[23]="Digit5";
    map[24]="Equal"; map[25]="Digit9"; map[26]="Digit7"; map[27]="Minus"; map[28]="Digit8"; map[29]="Digit0";
    map[30]="BracketRight"; map[31]="KeyO"; map[32]="KeyU"; map[33]="BracketLeft"; map[34]="KeyI"; map[35]="KeyP";
    map[36]="Enter"; map[37]="KeyL"; map[38]="KeyJ"; map[39]="Quote"; map[40]="KeyK"; map[41]="Semicolon";
    map[42]="Backslash"; map[43]="Comma"; map[44]="Slash"; map[45]="KeyN"; map[46]="KeyM"; map[47]="Period";
    map[48]="Tab"; map[49]="Space"; map[50]="Backquote"; map[51]="Backspace"; map[53]="Escape"; map[54]="MetaRight";
    map[55]="MetaLeft"; map[56]="ShiftLeft"; map[57]="CapsLock"; map[58]="AltLeft"; map[59]="ControlLeft"; map[60]="ShiftRight";
    map[61]="AltRight"; map[62]="ControlRight"; map[65]="NumpadDecimal"; map[67]="NumpadMultiply"; map[69]="NumpadAdd"; map[75]="NumpadDivide";
    map[76]="NumpadEnter"; map[78]="NumpadSubtract"; map[82]="Numpad0"; map[83]="Numpad1"; map[84]="Numpad2"; map[85]="Numpad3";
    map[86]="Numpad4"; map[87]="Numpad5"; map[88]="Numpad6"; map[89]="Numpad7"; map[91]="Numpad8"; map[92]="Numpad9";
    map[96]="F5"; map[97]="F6"; map[98]="F7"; map[99]="F3"; map[100]="F8"; map[101]="F9";
    map[103]="F11"; map[109]="F10"; map[111]="F12"; map[114]="Insert"; map[115]="Home"; map[116]="PageUp";
    map[117]="Delete"; map[118]="F4"; map[119]="End"; map[120]="F2"; map[121]="PageDown"; map[122]="F1";
    map[123]="ArrowLeft"; map[124]="ArrowRight"; map[125]="ArrowDown"; map[126]="ArrowUp";
    return map;
}
constexpr auto codes=makeCodes();

enum class Kind { Permissions, Privacy, Key, Move, Button };
enum class Focus { Off, Local, Unprotected, SecureInput, Protected, Unknown, NeedsAccessibility };
enum class KeyboardSource { Quartz, AppKit };

struct Event {
    Kind kind;
    const char* label=nullptr;
    double dx=0, dy=0;
    bool active=false, input=false, accessibility=false, mouse=false, keyboard=false;
};
struct Tap {
    CFMachPortRef port=nullptr;
    CFRunLoopSourceRef source=nullptr;
};
napi_threadsafe_function relay=nullptr;
CFRunLoopTimerRef permissionTimer=nullptr;
AXUIElementRef systemAccessibility=nullptr;
Tap keyboardTap, mouseTap;
id mouseMonitor=nil, keyboardMonitor=nil;
bool inputAllowed=false, accessibilityAllowed=false;
int lastCapabilities=-1, lastPrivacy=-1;
uint64_t previousMove=0;
double mouseDX=0, mouseDY=0;
struct KeyStamp {
    uint64_t time=0;
    KeyboardSource source=KeyboardSource::Quartz;
    bool modifiers=false;
};
std::array<KeyStamp,codes.size()> keyStamps{};

void setString(napi_env env,napi_value target,const char* name,const char* value) {
    napi_value string;
    napi_create_string_utf8(env,value,NAPI_AUTO_LENGTH,&string);
    napi_set_named_property(env,target,name,string);
}
void setBoolean(napi_env env,napi_value target,const char* name,bool value) {
    napi_value boolean;
    napi_get_boolean(env,value,&boolean);
    napi_set_named_property(env,target,name,boolean);
}
void setNumber(napi_env env,napi_value target,const char* name,double value) {
    napi_value number;
    napi_create_double(env,value,&number);
    napi_set_named_property(env,target,name,number);
}

void sendToJavaScript(napi_env env,napi_value fn,void*,void* data) {
    std::unique_ptr<Event> event(static_cast<Event*>(data));
    if (!env || !fn) return;
    napi_value object,undef;
    napi_create_object(env,&object);
    napi_get_undefined(env,&undef);
    switch (event->kind) {
        case Kind::Permissions:
            setString(env,object,"type","permissions");
            setBoolean(env,object,"input",event->input);
            setBoolean(env,object,"accessibility",event->accessibility);
            setBoolean(env,object,"mouse",event->mouse);
            setBoolean(env,object,"keyboard",event->keyboard);
            setString(env,object,"keyboardSource",event->label);
            break;
        case Kind::Privacy:
            setString(env,object,"type","privacy");
            setBoolean(env,object,"active",event->active);
            setString(env,object,"reason",event->label);
            break;
        case Kind::Key:
            setString(env,object,"type","key");
            setString(env,object,"code",event->label);
            break;
        case Kind::Move:
            setString(env,object,"type","move");
            setNumber(env,object,"dx",event->dx);
            setNumber(env,object,"dy",event->dy);
            break;
        case Kind::Button:
            setString(env,object,"type","button");
            setString(env,object,"name",event->label);
            setBoolean(env,object,"active",event->active);
            break;
    }
    napi_call_function(env,undef,fn,1,&object,nullptr);
}

bool emit(Event event) {
    if (!relay) return false;
    auto payload=std::make_unique<Event>(event);
    if (napi_call_threadsafe_function(relay,payload.get(),napi_tsfn_nonblocking)!=napi_ok) return false;
    payload.release();
    return true;
}

AXUIElementRef copyElement(AXUIElementRef scope,CFStringRef attribute) {
    CFTypeRef item=nullptr;
    const auto status=AXUIElementCopyAttributeValue(scope,attribute,&item);
    if (status==kAXErrorSuccess && item && CFGetTypeID(item)==AXUIElementGetTypeID()) return (AXUIElementRef)item;
    if (item) CFRelease(item);
    return nullptr;
}

bool hasAccessibilityAccess() {
    if (AXIsProcessTrusted()) return true;
    // During a settings change, confirm access against the same system query used for focus.
    AXUIElementRef focusedApplication=copyElement(systemAccessibility,kAXFocusedApplicationAttribute);
    if (!focusedApplication) return false;
    CFRelease(focusedApplication);
    return true;
}

Focus classify(AXUIElementRef element) {
    AXUIElementSetMessagingTimeout(element,.055f);
    CFTypeRef rawRole=nullptr,rawSubrole=nullptr;
    const auto roleError=AXUIElementCopyAttributeValue(element,kAXRoleAttribute,&rawRole);
    const auto subroleError=AXUIElementCopyAttributeValue(element,kAXSubroleAttribute,&rawSubrole);
    NSString* role=roleError==kAXErrorSuccess&&rawRole&&CFGetTypeID(rawRole)==CFStringGetTypeID()
        ?(__bridge NSString*)rawRole:nil;
    NSString* subrole=subroleError==kAXErrorSuccess&&rawSubrole&&CFGetTypeID(rawSubrole)==CFStringGetTypeID()
        ?(__bridge NSString*)rawSubrole:nil;
    NSString* tags=[[[role stringByAppendingString:@" "] stringByAppendingString:subrole?:@""] lowercaseString];
    Focus result=Focus::Unknown;
    if ([tags containsString:@"secure"] || [tags containsString:@"password"] ||
        [subrole isEqualToString:(__bridge NSString*)kAXSecureTextFieldSubrole]) {
        result=Focus::Protected;
    } else if (role.length && ![role isEqualToString:@"AXUnknown"] && ![role isEqualToString:@"AXApplication"]) {
        const bool textEditor=[role isEqualToString:@"AXTextField"] || [role isEqualToString:@"AXTextArea"] ||
            [role isEqualToString:@"AXComboBox"] || [role isEqualToString:@"AXSearchField"];
        if (!textEditor || subrole || subroleError==kAXErrorNoValue || subroleError==kAXErrorAttributeUnsupported) {
            result=Focus::Unprotected;
        }
    }
    if (rawRole) CFRelease(rawRole);
    if (rawSubrole) CFRelease(rawSubrole);
    return result;
}

Focus focusedField() {
    if (IsSecureEventInputEnabled()) return Focus::SecureInput;
    if (!accessibilityAllowed) return Focus::NeedsAccessibility;
    const pid_t foreground=NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier;
    if (foreground==getpid()) return Focus::Local;
    if (foreground<=0) return Focus::Unknown;

    // The active application's AX tree may delegate its focused element to a renderer process.
    AXUIElementRef application=AXUIElementCreateApplication(foreground);
    AXUIElementSetMessagingTimeout(application,.055f);
    AXUIElementRef focus=copyElement(application,kAXFocusedUIElementAttribute);
    if (!focus) {
        AXUIElementRef window=copyElement(application,kAXFocusedWindowAttribute);
        if (window) {
            AXUIElementSetMessagingTimeout(window,.055f);
            focus=copyElement(window,kAXFocusedUIElementAttribute);
            CFRelease(window);
        }
    }
    CFRelease(application);
    if (!focus) {
        focus=copyElement(systemAccessibility,kAXFocusedUIElementAttribute);
        pid_t owner=0;
        if (focus && (AXUIElementGetPid(focus,&owner)!=kAXErrorSuccess || owner!=foreground)) {
            CFRelease(focus);
            focus=nullptr;
        }
    }
    if (!focus) return Focus::Unknown;
    const auto result=classify(focus);
    CFRelease(focus);
    if (IsSecureEventInputEnabled()) return Focus::SecureInput;
    return NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier==foreground?result:Focus::Unknown;
}

void publishPrivacy(Focus focus) {
    if (lastPrivacy==static_cast<int>(focus)) return;
    const char* reason="";
    switch (focus) {
        case Focus::Local: reason="local";break;
        case Focus::Unprotected: reason="clear";break;
        case Focus::SecureInput: reason="secureInput";break;
        case Focus::Protected: reason="protectedField";break;
        case Focus::Unknown: reason="focusUnknown";break;
        case Focus::NeedsAccessibility: reason="needsAccessibility";break;
        default: break;
    }
    const bool active=focus==Focus::SecureInput || focus==Focus::Protected || focus==Focus::Unknown;
    if (emit({.kind=Kind::Privacy,.label=reason,.active=active})) lastPrivacy=static_cast<int>(focus);
}
void mouseMove(double dx,double dy,uint64_t timestamp) {
    mouseDX+=dx;
    mouseDY+=dy;
    if (timestamp-previousMove<16000000) return;
    previousMove=timestamp;
    emit({.kind=Kind::Move,.dx=mouseDX,.dy=mouseDY});
    mouseDX=mouseDY=0;
}
void mouseButton(const char* name,bool active) {
    emit({.kind=Kind::Button,.label=name,.active=active});
}

void handleKey(int64_t key,CGEventFlags flags,bool modifiers,bool repeating,uint64_t timestamp,KeyboardSource source) {
    if (key<0 || key>=static_cast<int64_t>(codes.size()) || !codes[key] || repeating) return;
    const CGEventFlags shortcuts=kCGEventFlagMaskCommand|kCGEventFlagMaskControl|kCGEventFlagMaskAlternate;
    if (!modifiers && (flags&shortcuts)) return;
    auto& previous=keyStamps[key];
    const auto difference=timestamp>=previous.time?timestamp-previous.time:previous.time-timestamp;
    if (previous.time && timestamp && previous.source!=source && previous.modifiers==modifiers && difference<=5000000) {
        return;
    }
    previous={timestamp,source,modifiers};
    const auto focus=focusedField();
    publishPrivacy(focus);
    if (focus!=Focus::Unprotected) return;
    if (modifiers) {
        CGEventFlags modifier=0;
        switch(key) {
            case 54: case 55: modifier=kCGEventFlagMaskCommand;break;
            case 56: case 60: modifier=kCGEventFlagMaskShift;break;
            case 57: modifier=kCGEventFlagMaskAlphaShift;break;
            case 58: case 61: modifier=kCGEventFlagMaskAlternate;break;
            case 59: case 62: modifier=kCGEventFlagMaskControl;break;
        }
        if (!(flags&modifier)) return;
    }
    emit({.kind=Kind::Key,.label=codes[key]});
}

CGEventRef keysCallback(CGEventTapProxy,CGEventType type,CGEventRef event,void*) {
    if (type==kCGEventTapDisabledByTimeout || type==kCGEventTapDisabledByUserInput) {
        if (keyboardTap.port) CGEventTapEnable(keyboardTap.port,true);
        return event;
    }
    @autoreleasepool {
        const bool modifiers=type==kCGEventFlagsChanged;
        const bool repeating=!modifiers&&CGEventGetIntegerValueField(event,kCGKeyboardEventAutorepeat);
        handleKey(CGEventGetIntegerValueField(event,kCGKeyboardEventKeycode),CGEventGetFlags(event),modifiers,
                  repeating,CGEventGetTimestamp(event),KeyboardSource::Quartz);
    }
    return event;
}

CGEventRef mouseCallback(CGEventTapProxy,CGEventType type,CGEventRef event,void*) {
    switch (type) {
        case kCGEventTapDisabledByTimeout:
        case kCGEventTapDisabledByUserInput:
            if (mouseTap.port) CGEventTapEnable(mouseTap.port,true);
            break;
        case kCGEventMouseMoved:
        case kCGEventLeftMouseDragged:
        case kCGEventRightMouseDragged:
        case kCGEventOtherMouseDragged:
            mouseMove(CGEventGetIntegerValueField(event,kCGMouseEventDeltaX),
                      CGEventGetIntegerValueField(event,kCGMouseEventDeltaY),CGEventGetTimestamp(event));
            break;
        case kCGEventLeftMouseDown: mouseButton("left",true);break;
        case kCGEventLeftMouseUp: mouseButton("left",false);break;
        case kCGEventRightMouseDown: mouseButton("right",true);break;
        case kCGEventRightMouseUp: mouseButton("right",false);break;
        case kCGEventScrollWheel: mouseButton("wheel",true);break;
        default: break;
    }
    return event;
}

void closeTap(Tap& tap) {
    if (tap.source) {
        CFRunLoopRemoveSource(CFRunLoopGetMain(),tap.source,kCFRunLoopCommonModes);
        CFRelease(tap.source);
    }
    if (tap.port) {
        CFMachPortInvalidate(tap.port);
        CFRelease(tap.port);
    }
    tap={};
}

bool openTap(Tap& tap,CGEventMask events,CGEventTapCallBack callback,CGEventTapLocation location=kCGSessionEventTap) {
    tap.port=CGEventTapCreate(location,kCGHeadInsertEventTap,kCGEventTapOptionListenOnly,events,callback,nullptr);
    if (!tap.port) return false;
    tap.source=CFMachPortCreateRunLoopSource(nullptr,tap.port,0);
    if (!tap.source) {closeTap(tap);return false;}
    CFRunLoopAddSource(CFRunLoopGetMain(),tap.source,kCFRunLoopCommonModes);
    CGEventTapEnable(tap.port,true);
    return true;
}

void checkTap(Tap& tap) {
    if (!tap.port) return;
    if (!CFMachPortIsValid(tap.port)) closeTap(tap);
    else if (!CGEventTapIsEnabled(tap.port)) CGEventTapEnable(tap.port,true);
}

void startKeyboard() {
    if (!inputAllowed) closeTap(keyboardTap);
    else checkTap(keyboardTap);
    if (inputAllowed && !keyboardTap.port) {
        const auto events=CGEventMaskBit(kCGEventKeyDown)|CGEventMaskBit(kCGEventFlagsChanged);
        if (!openTap(keyboardTap,events,keysCallback)) {
            openTap(keyboardTap,events,keysCallback,kCGAnnotatedSessionEventTap);
        }
    }
    if (!accessibilityAllowed && keyboardMonitor) {
        [NSEvent removeMonitor:keyboardMonitor];
        keyboardMonitor=nil;
    }
    if (accessibilityAllowed && !keyboardMonitor) {
        keyboardMonitor=[NSEvent addGlobalMonitorForEventsMatchingMask:NSEventMaskKeyDown|NSEventMaskFlagsChanged
            handler:^(NSEvent* event) {
                const bool modifiers=event.type==NSEventTypeFlagsChanged;
                CGEventRef raw=event.CGEvent;
                const uint64_t timestamp=raw?CGEventGetTimestamp(raw):static_cast<uint64_t>(event.timestamp*1000000000.0);
                handleKey(event.keyCode,event.modifierFlags,modifiers,!modifiers&&event.isARepeat,timestamp,KeyboardSource::AppKit);
            }];
    }
}

void startMouse() {
    if (mouseTap.port || mouseMonitor) return;
    const CGEventMask mask=CGEventMaskBit(kCGEventMouseMoved)|CGEventMaskBit(kCGEventLeftMouseDragged)|
        CGEventMaskBit(kCGEventRightMouseDragged)|CGEventMaskBit(kCGEventOtherMouseDragged)|
        CGEventMaskBit(kCGEventLeftMouseDown)|CGEventMaskBit(kCGEventLeftMouseUp)|CGEventMaskBit(kCGEventRightMouseDown)|
        CGEventMaskBit(kCGEventRightMouseUp)|CGEventMaskBit(kCGEventScrollWheel);
    if (openTap(mouseTap,mask,mouseCallback)) return;
    mouseMonitor=[NSEvent addGlobalMonitorForEventsMatchingMask:
        NSEventMaskMouseMoved|NSEventMaskLeftMouseDragged|NSEventMaskRightMouseDragged|NSEventMaskOtherMouseDragged|
        NSEventMaskLeftMouseDown|NSEventMaskLeftMouseUp|NSEventMaskRightMouseDown|NSEventMaskRightMouseUp|NSEventMaskScrollWheel
        handler:^(NSEvent* event) {
            switch (event.type) {
                case NSEventTypeLeftMouseDown: mouseButton("left",true);break;
                case NSEventTypeLeftMouseUp: mouseButton("left",false);break;
                case NSEventTypeRightMouseDown: mouseButton("right",true);break;
                case NSEventTypeRightMouseUp: mouseButton("right",false);break;
                case NSEventTypeScrollWheel: mouseButton("wheel",true);break;
                default: mouseMove(event.deltaX,event.deltaY,event.timestamp*1000000000.0);break;
            }
        }];
}

void refresh() {
    @autoreleasepool {
        inputAllowed=CGPreflightListenEventAccess();
        accessibilityAllowed=hasAccessibilityAccess();
        checkTap(mouseTap);
        startMouse();
        startKeyboard();
        const bool mouse=mouseTap.port || mouseMonitor;
        const bool keyboard=accessibilityAllowed && (keyboardTap.port || keyboardMonitor);
        const int source=(keyboardTap.port?1:0)|(keyboardMonitor?2:0);
        const int capabilities=inputAllowed|(accessibilityAllowed<<1)|(mouse<<2)|(keyboard<<3)|(source<<4);
        if (capabilities!=lastCapabilities && emit({.kind=Kind::Permissions,
            .label=source==3?"both":source==1?"quartz":source==2?"appkit":"none",.input=inputAllowed,
            .accessibility=accessibilityAllowed,.mouse=mouse,.keyboard=keyboard})) lastCapabilities=capabilities;
        publishPrivacy(keyboard?focusedField():accessibilityAllowed?Focus::Off:Focus::NeedsAccessibility);
    }
}

void stop() {
    if (permissionTimer) {
        CFRunLoopTimerInvalidate(permissionTimer);
        CFRelease(permissionTimer);
        permissionTimer=nullptr;
    }
    closeTap(keyboardTap);
    closeTap(mouseTap);
    if (mouseMonitor) {[NSEvent removeMonitor:mouseMonitor];mouseMonitor=nil;}
    if (keyboardMonitor) {[NSEvent removeMonitor:keyboardMonitor];keyboardMonitor=nil;}
    if (systemAccessibility) {CFRelease(systemAccessibility);systemAccessibility=nullptr;}
    if (relay) {napi_release_threadsafe_function(relay,napi_tsfn_abort);relay=nullptr;}
    lastCapabilities=lastPrivacy=-1;
    keyStamps={};
    previousMove=0;
    mouseDX=mouseDY=0;
}

napi_value start(napi_env env,napi_callback_info info) {
    size_t argc=1;
    napi_value callback,name;
    napi_get_cb_info(env,info,&argc,&callback,nullptr,nullptr);
    if (relay || argc!=1) return nullptr;
    napi_create_string_utf8(env,"cyberpet-input",NAPI_AUTO_LENGTH,&name);
    if (napi_create_threadsafe_function(env,callback,nullptr,name,128,1,nullptr,nullptr,nullptr,sendToJavaScript,&relay)!=napi_ok) {
        napi_throw_error(env,nullptr,"Could not start input event bridge");
        return nullptr;
    }
    napi_unref_threadsafe_function(env,relay);
    systemAccessibility=AXUIElementCreateSystemWide();
    AXUIElementSetMessagingTimeout(systemAccessibility,.035f);
    refresh();
    permissionTimer=CFRunLoopTimerCreate(nullptr,CFAbsoluteTimeGetCurrent()+.25,.25,0,0,
        [](CFRunLoopTimerRef,void*) {refresh();},nullptr);
    if (permissionTimer) CFRunLoopAddTimer(CFRunLoopGetMain(),permissionTimer,kCFRunLoopCommonModes);
    return nullptr;
}
napi_value stopCallback(napi_env,napi_callback_info) {stop();return nullptr;}
napi_value inputRequest(napi_env env,napi_callback_info) {
    napi_value result;
    napi_get_boolean(env,CGRequestListenEventAccess(),&result);
    return result;
}
napi_value accessibilityRequest(napi_env env,napi_callback_info) {
    NSDictionary* options=@{(__bridge NSString*)kAXTrustedCheckOptionPrompt:@YES};
    napi_value result;
    napi_get_boolean(env,AXIsProcessTrustedWithOptions((__bridge CFDictionaryRef)options),&result);
    return result;
}
}

NAPI_MODULE_INIT() {
    const napi_property_descriptor descriptors[]={
        {"start",nullptr,start}, {"stop",nullptr,stopCallback},
        {"requestInput",nullptr,inputRequest}, {"requestAccessibility",nullptr,accessibilityRequest}
    };
    napi_define_properties(env,exports,std::size(descriptors),descriptors);
    napi_add_env_cleanup_hook(env,[](void*) {stop();},nullptr);
    return exports;
}
