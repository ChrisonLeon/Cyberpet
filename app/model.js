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
    guinea:{name:'抹茶牛奶',case:'#59704d',rim:'#96a87a',deck:'#4a5d3e',main:'#f6edd2',mods:'#b7c495',accent:'#e7bd80',glow:'#fff09d',mouse:'#8f9f6e'},
    tech:{name:'未来科技',case:'#23313f',rim:'#57859a',deck:'#172937',main:'#426477',mods:'#335069',accent:'#64e4df',glow:'#b3fff3',mouse:'#477c8c',legend:'#f3ffff',detail:'tech'},
    esports:{name:'炫彩电竞',case:'#302347',rim:'#a964ca',deck:'#21182f',main:'#524274',mods:'#6a467d',accent:'#ff75b4',glow:'#dcfd76',mouse:'#76518c',legend:'#fff7ff',detail:'esports'},
    pink:{name:'樱花粉',case:'#975575',rim:'#e995b3',deck:'#97516e',main:'#ffe0ec',mods:'#f3b1c8',accent:'#ff9ec1',glow:'#fff3b8',mouse:'#f0a7c3',detail:'pink'},
    cute:{name:'糖果派对',case:'#706098',rim:'#b799dc',deck:'#7868aa',main:'#fff2c9',mods:'#c8ebef',accent:'#ffb8cb',glow:'#faffc7',mouse:'#b9a2e6',detail:'cute'},
    retro:{name:'复古米灰',case:'#867466',rim:'#b8a691',deck:'#827161',main:'#efe1c6',mods:'#c3b49c',accent:'#c8a294',glow:'#fff2a8',mouse:'#aa9580',detail:'retro'}
  };
  const equipment=settings=>sets[settings.gear==='match'?settings.pet:settings.gear];
  const characterPresets = {
    baixiaochun: {
      avatar: {name:'白小纯',url:'assets/baixiaochun.png'},
      audio: {name:'白小纯 · 能别放屁吗',url:'assets/baixiaochun.mp3'}
    }
  };
  const douyin='https://v.douyin.com/TynhJBIGu9k/';
  const bodyOutline=4;
  const defaults = {pet:'black', gear:'match', keyboardLayout:'full108', scale:100, orientation:'reverse', headScale:100, avatarOutline:bodyOutline, headLocked:true, headX:0, headY:0, accessory:'none', avatar:null, audio:null, characterPreset:'', message:'', keySound:'mahjong', keyVolume:45, purr:true, muted:false, privacy:false, edgeClimb:'system'};
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const mediaName = /^[a-f0-9-]{36}\.(png|apng|gif|webp|jpg|jpeg|avif|mp3|wav|ogg|m4a|aac|flac|opus)$/;
  function normalize(source = {}) {
    const settings = {...defaults};
    for (const [key, value] of Object.entries(source ?? {})) {
      if (!Object.hasOwn(defaults, key)) continue;
      if (key === 'pet' && Object.hasOwn(pets, value)) settings.pet = value;
      if (key === 'characterPreset' && typeof value==='string' && Object.hasOwn(characterPresets,value)) settings[key]=value;
      if (key === 'gear' && (value==='match' || Object.hasOwn(sets,value))) settings.gear=value;
      if (key === 'keyboardLayout' && Object.hasOwn(keyboards,value)) settings.keyboardLayout=value;
      if (key === 'keySound' && ['mahjong','blue','mokugyo','catpaw'].includes(value)) settings[key] = value;
      if (key === 'keyVolume' && Number.isFinite(value)) settings[key] = clamp(value,0,100);
      if (key === 'orientation' && ['reverse','forward'].includes(value)) settings.orientation = value;
      if (key === 'edgeClimb' && ['system','on','off'].includes(value)) settings.edgeClimb = value;
      if (key === 'accessory' && ['none','bell','collar','bow'].includes(value)) settings.accessory = value;
      if (['headLocked','purr','muted','privacy'].includes(key) && typeof value === 'boolean') settings[key] = value;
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
  const arrowRow = [['ArrowLeft','←'],['ArrowDown','↓'],['ArrowRight','→']];
  const nav98 = [
    [[null],['Delete','Del']], [[null],['PageUp','Pg↑']], [[null],['PageDown','Pg↓']], [],
    [[null],['ArrowUp','↑']], arrowRow
  ];
  const main98 = [...main.slice(0,5),main[5].filter(([code])=>code!=='ContextMenu')];
  const main65 = [
    [['Escape','Esc'],...main[1].slice(1),['Delete','Del']],
    [...main[2],['PageUp','Pg↑']],
    [...main[3],['PageDown','Pg↓']],
    [...main[4].filter(([code])=>!['IntlBackslash','ShiftRight'].includes(code)),['ShiftRight','Shift',1.35],['ArrowUp','↑'],['End','End']],
    [['ControlLeft','Ctrl',1.25],['MetaLeft','◆',1.25],['AltLeft','Alt',1.25],['Space','⎵',6],
      ['AltRight','Alt',1.25],['Fn','Fn'],['ControlRight','Ctrl'],...arrowRow]
  ];
  const macRows = [
    [['Escape','esc',1.4],...main[0].slice(1),['Power','⏻']],
    main[1].map(key=>key[0]==='Backspace'?['Backspace','delete',2]:key),
    main[2],
    main[3].map(key=>key[0]==='Enter'?['Enter','return',2.25]:key),
    main[4].filter(([code])=>code!=='IntlBackslash'),
    [['Fn','fn'],['ControlLeft','⌃',1.15],['AltLeft','⌥',1.15],['MetaLeft','⌘',1.35],['Space','⎵',5.75],
      ['MetaRight','⌘',1.35],['AltRight','⌥',1.15],...arrowRow]
  ];

  function makeKeys(rows,start,width,pitch,fixedUnits) {
    return rows.flatMap((row,rowIndex) => {
      const units = fixedUnits ?? row.reduce((total, [, , unit=1]) => total + unit, 0);
      let offset = 0;
      return row.flatMap(([code,label,unit=1,height=1])=>{
        const x = start + offset;
        const w = width * unit / units;
        offset += w;
        return code?[{code,label,x,y:7+rowIndex*pitch,w:w-2,h:height*pitch-(rowIndex===0?4:2.8)}]:[];
      });
    });
  }
  const laptopKeys=makeKeys(macRows,12,298,10.65);
  const down=laptopKeys.find(key=>key.code==='ArrowDown');
  const halfArrow=(down.h-1.1)/2;
  laptopKeys.push({...down,code:'ArrowUp',label:'↑',h:halfArrow});
  for (const key of laptopKeys.filter(({code})=>['ArrowLeft','ArrowRight','ArrowDown'].includes(code))) {
    key.y+=key.h-halfArrow;
    key.h=halfArrow;
  }
  function keyboard(name,w,h,keys,caseDepth=7) {
    return {name,w,h,x:224-w/2,y:329-h,keys,reverseKeys:[...keys].reverse(),
      byCode:new Map(keys.map(key=>[key.code,key])),caseDepth};
  }
  const mediaRow = [['AudioVolumeMute','♪×'],['AudioVolumeDown','♪−'],['AudioVolumeUp','♪+']];
  const keyboards={
    compact65:keyboard('65% 紧凑',302,77,makeKeys(main65,11,282,12.8)),
    compact98:keyboard('98 紧凑',352,88,[
      ...makeKeys(main98,9,241,13),...makeKeys(nav98,251,41,13,3),...makeKeys(numpad,294,49,13,4)
    ]),
    full108:keyboard('108 全尺寸',388,88,[
      ...makeKeys(main,9,266,13),...makeKeys(navigation,280,43,13,3),...makeKeys([mediaRow,...numpad.slice(1)],328,53,13,4)
    ]),
    macbook:keyboard('MacBook',322,74,laptopKeys,3)
  };
  const keys=keyboards.full108.keys;
  const keyMap=new Map(keys.map(key=>[key.code,key]));
  for (const layout of Object.values(keyboards)) {
    for (const key of layout.keys) if (!keyMap.has(key.code)) keyMap.set(key.code,key);
  }
  const lookup = code => keyMap.get(code);

  const headFields = ['avatar','headScale','avatarOutline','headLocked','headX','headY'];
  function headSettings(source) {
    const settings=normalize(source);
    return Object.fromEntries(headFields.map(field=>[field,settings[field]]));
  }
  const api = {pets, sets, keyboards, equipment, characterPresets, douyin, defaults, bodyOutline, clamp, normalize, headSettings, keys, lookup, mediaName};
  if (typeof module !== 'undefined') module.exports = api;
  else globalThis.CyberModel = api;
})();
