'use strict';
(() => {
  const pets = {
    black: {name:'黑猫', fur:'#3e373e', shade:'#28232d', light:'#63565d', ear:'#8e646c', eyes:'#f9c64c', kind:'cat'},
    white: {name:'白猫', fur:'#fff5ec', shade:'#d8c9d7', light:'#ffffff', ear:'#f4bbb7', eyes:'#78a7dd', kind:'cat'},
    orange: {name:'橘猫', fur:'#f8a656', shade:'#db704c', light:'#ffda9e', ear:'#fa9f94', eyes:'#925845', kind:'cat'},
    calico: {name:'花猫', fur:'#f9e9d5', shade:'#cfafa3', light:'#fffaeb', ear:'#efab9c', eyes:'#8a6654', kind:'cat'},
    guinea: {name:'豚鼠', fur:'#f5dfbd', shade:'#cfa77f', light:'#fff3da', ear:'#e9a294', eyes:'#412d29', kind:'guinea'}
  };
  const sets={
    black:{name:'莓粉奶油',case:'#544452',rim:'#a27582',deck:'#4b3948',main:'#fff0db',mods:'#d9b9a6',accent:'#eb94a2',glow:'#ffd498',mouse:'#8e6877'},
    white:{name:'雾蓝糖霜',case:'#547788',rim:'#9dc0c8',deck:'#4c7382',main:'#f9f6e9',mods:'#a6cfdb',accent:'#eeadba',glow:'#fdf0a3',mouse:'#9bbcc9'},
    orange:{name:'焦糖布丁',case:'#936244',rim:'#c18959',deck:'#836045',main:'#fff0d0',mods:'#e8ba86',accent:'#ef9270',glow:'#fff195',mouse:'#d1a16a'},
    calico:{name:'樱桃苏打',case:'#804d62',rim:'#c97888',deck:'#714757',main:'#fff0df',mods:'#e6b3be',accent:'#f092ab',glow:'#fff1a3',mouse:'#c0778d'},
    guinea:{name:'抹茶牛奶',case:'#59704d',rim:'#96a87a',deck:'#4a5d3e',main:'#f6edd2',mods:'#b7c495',accent:'#e7bd80',glow:'#fff09d',mouse:'#8f9f6e'}
  };
  const equipment=settings=>sets[settings.gear==='match'?settings.pet:settings.gear];
  const douyin='https://v.douyin.com/TynhJBIGu9k/';
  const bodyOutline=4;
  const defaults = {pet:'black', gear:'match', scale:100, orientation:'reverse', headScale:100, avatarOutline:bodyOutline, headLocked:true, headX:0, headY:0, accessory:'none', avatar:null, audio:null, message:'', keySound:'mahjong', keyVolume:45, muted:false, privacy:false};
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const mediaName = /^[a-f0-9-]{36}\.(png|apng|gif|webp|jpg|jpeg|avif|mp3|wav|ogg|m4a|aac|flac|opus)$/;
  function normalize(source = {}) {
    const settings = {...defaults};
    for (const [key, value] of Object.entries(source ?? {})) {
      if (!Object.hasOwn(defaults, key)) continue;
      if (key === 'pet' && Object.hasOwn(pets, value)) settings.pet = value;
      if (key === 'gear' && (value==='match' || Object.hasOwn(sets,value))) settings.gear=value;
      if (key === 'keySound' && ['mahjong','blue','mokugyo','catpaw'].includes(value)) settings[key] = value;
      if (key === 'keyVolume' && Number.isFinite(value)) settings[key] = clamp(value,0,100);
      if (key === 'orientation' && ['reverse','forward'].includes(value)) settings.orientation = value;
      if (key === 'accessory' && ['none','bell','collar','bow'].includes(value)) settings.accessory = value;
      if (['headLocked','muted','privacy'].includes(key) && typeof value === 'boolean') settings[key] = value;
      if (key === 'message' && typeof value === 'string') settings.message = value.slice(0, 80);
      if (['scale','headScale','avatarOutline','headX','headY'].includes(key) && Number.isFinite(value)) {
        const bounds = {scale:[55,150],headScale:[55,160],avatarOutline:[0,12],headX:[-130,130],headY:[-36,68]};
        settings[key] = clamp(value, ...bounds[key]);
      }
      if (['avatar','audio'].includes(key) && value && typeof value.id === 'string' &&
          mediaName.test(value.id) && typeof value.name === 'string') settings[key] = {id:value.id,name:value.name.slice(0,180)};
    }
    return settings;
  }

  const main = [
    [['Escape','Esc',1], ...Array.from({length:12}, (_,i)=>['F'+(i+1),'F'+(i+1),1])],
    [['Backquote','`',1], ...'1234567890'.split('').map(n=>['Digit'+n,n,1]),['Minus','−',1],['Equal','=',1],['Backspace','⌫',2]],
    [['Tab','Tab',1.5], ...'QWERTYUIOP'.split('').map(n=>['Key'+n,n,1]),['BracketLeft','[',1],['BracketRight',']',1],['Backslash','\\',1.5]],
    [['CapsLock','Caps',1.75], ...'ASDFGHJKL'.split('').map(n=>['Key'+n,n,1]),['Semicolon',';',1],['Quote',"'",1],['Enter','↵',2.25]],
    [['ShiftLeft','Shift',2.25], ...'ZXCVBNM'.split('').map(n=>['Key'+n,n,1]),['Comma',',',1],['Period','.',1],['Slash','/',1],['IntlBackslash','§',1],['ShiftRight','Shift',1.75]],
    [['ControlLeft','Ctrl',1.25],['MetaLeft','◆',1.25],['AltLeft','Alt',1.25],['Space','⎵',6],['AltRight','Alt',1.2],['MetaRight','◆',1],['ContextMenu','≡',1],['ControlRight','Ctrl',1.25]]
  ];
  const navigation = [
    [['PrintScreen','Prt'],['ScrollLock','Scr'],['Pause','Pau']],
    [['Insert','Ins'],['Home','↖'],['PageUp','Pg↑']],
    [['Delete','Del'],['End','↘'],['PageDown','Pg↓']],
    [],
    [[null],['ArrowUp','↑']],
    [['ArrowLeft','←'],['ArrowDown','↓'],['ArrowRight','→']]
  ];
  const numpad = [
    [],
    [['NumLock','Num'],['NumpadDivide','/'],['NumpadMultiply','×'],['NumpadSubtract','−']],
    [['Numpad7','7'],['Numpad8','8'],['Numpad9','9'],['NumpadAdd','+',1,2]],
    [['Numpad4','4'],['Numpad5','5'],['Numpad6','6']],
    [['Numpad1','1'],['Numpad2','2'],['Numpad3','3'],['NumpadEnter','↵',1,2]],
    [['Numpad0','0',2],['NumpadDecimal','.']]
  ];
  function makeKeys(rows, start, width, fixedUnits) {
    return rows.flatMap((row, line) => {
      const units = fixedUnits ?? row.reduce((total, [, , unit=1]) => total + unit, 0);
      let offset = 0;
      return row.flatMap(([code,label,unit=1,height=1])=>{
        const x = start + offset;
        const w = width * unit / units;
        offset += w;
        return code?[{code,label,x,y:8+line*13,w:w-2,h:(line===0?8:10)+(height-1)*13}]:[];
      });
    });
  }
  const keys = [...makeKeys(main,9,266),...makeKeys(navigation,280,43,3),...makeKeys(numpad,328,53,4)];
  const keyMap = new Map(keys.map(key => [key.code,key]));
  const lookup = code => keyMap.get(code);

  const headFields = ['avatar','headScale','avatarOutline','headLocked','headX','headY'];
  function headSettings(source) {
    const settings=normalize(source);
    return Object.fromEntries(headFields.map(field=>[field,settings[field]]));
  }
  const api = {pets, sets, equipment, douyin, defaults, bodyOutline, clamp, normalize, headSettings, keys, lookup, mediaName};
  if (typeof module !== 'undefined') module.exports = api;
  else globalThis.CyberModel = api;
})();
