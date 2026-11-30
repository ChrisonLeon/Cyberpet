'use strict';
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  body: 'black',        // black 小黑猫身 | bluewhite 蓝白小猫身 | orange 橘猫身 | cream 奶黄猫身 | guinea 小豚鼠身（白小纯专属）
  headMode: 'cartoon',  // cartoon Q版猫头（默认）| photo 真人抠头（图片或视频）
  head: null,           // null = 内置默认头像，否则是 userData/heads 下的绝对路径
  headScale: 1.1,
  headOffset: null,     // 头像相对默认位置的偏移 {x, y}
  headLock: false,      // 锁定头像位置：锁定后不能拖动头像
  petScale: 1.0,        // 整体大小（窗口 + 内容一起缩放）
  angryText: '能别放屁吗🔥', // 暴走（快速敲键盘）时头顶显示的文字；留空则不显示文字，配音/动图照常
  kbDir: 'reverse',     // 键鼠方向：reverse 反向（默认，鼠标在右）| forward 正向（键盘朝向宠物自己，鼠标在左）
  sticker: true,        // 贴纸白边
  stickerWidth: 1,      // 贴纸白边粗细 0–4px（0 = 无白边纯剪影）
  keyBubbles: true,     // 按键气泡
  keySfx: true,         // 键盘音效
  sfxOn: true,          // 合成音效总开关（键盘音 / 暴走吼声 / 喵 / 呼噜）
  sfxVolume: 0.55,      // 合成音效音量 0~1（导入配音不受它控制）
  privacy: false,       // 隐私防截屏/录屏
  hookOn: true,         // 键鼠监听总开关（托盘可关）：输入异常时可应急关闭监听
  switchSound: 'mahjong',
  desk: 'bluewhite',    // bluewhite 蓝白桌面（默认）| transparent 透明 | dark 暗夜 | none 无道具
  alwaysOnTop: true,
  petVisible: true,
  panelVisible: true,
  voice: null,          // 导入的配音文件路径
  // 上次选文件时所在的目录：下次打开选择框直接从那里开始（不提供配置界面）
  lastImageDir: null,
  lastVideoDir: null,
  lastAudioDir: null,
  petPos: null,
  panelPos: null,
  installChecked: false, // macOS：已在「应用程序」目录或用户已拒绝移动提示
  installCounted: false, // 安装计数：首次安装成功上报一次后置位，之后不再请求网络
};

const ENUMS = {
  body: ['black', 'bluewhite', 'orange', 'cream', 'guinea'],
  headMode: ['photo', 'cartoon'],
  switchSound: ['mahjong', 'blue', 'woodfish', 'kitten'],
  desk: ['transparent', 'bluewhite', 'dark', 'none'],
  kbDir: ['reverse', 'forward'],
};
const BOOLEANS = ['sticker', 'keyBubbles', 'keySfx', 'sfxOn', 'hookOn', 'privacy', 'alwaysOnTop', 'petVisible', 'panelVisible', 'headLock', 'installChecked'];
const PATHS = ['head', 'voice', 'lastImageDir', 'lastVideoDir', 'lastAudioDir'];
const STRINGS = ['angryText']; // 自由文本：trim 后按字符数截断，允许留空

function clipText(v) {
  return Array.from(String(v).trim()).slice(0, 20).join('');
}

function isPos(v) {
  return !!v && Number.isFinite(v.x) && Number.isFinite(v.y);
}

// 只放行认识的字段和合法取值，渲染进程传什么都不会把配置写坏
function sanitize(patch = {}) {
  const out = {};
  if (!patch || typeof patch !== 'object') return out;
  for (const [key, values] of Object.entries(ENUMS)) {
    if (values.includes(patch[key])) out[key] = patch[key];
  }
  for (const key of BOOLEANS) {
    if (typeof patch[key] === 'boolean') out[key] = patch[key];
  }
  if (Number.isFinite(patch.headScale)) {
    out.headScale = Math.min(1.4, Math.max(0.6, Math.round(patch.headScale * 100) / 100));
  }
  if (Number.isFinite(patch.stickerWidth)) {
    out.stickerWidth = Math.min(4, Math.max(0, Math.round(patch.stickerWidth * 100) / 100));
  }
  if (Number.isFinite(patch.sfxVolume)) {
    out.sfxVolume = Math.min(1, Math.max(0, Math.round(patch.sfxVolume * 100) / 100));
  }
  if (Number.isFinite(patch.petScale)) {
    out.petScale = Math.min(1.5, Math.max(0.6, Math.round(patch.petScale * 20) / 20));
  }
  if (patch.headOffset === null) out.headOffset = null;
  else if (patch.headOffset && typeof patch.headOffset === 'object'
    && Number.isFinite(patch.headOffset.x) && Number.isFinite(patch.headOffset.y)) {
    const cl = (v) => Math.round(Math.min(120, Math.max(-120, v)));
    out.headOffset = { x: cl(patch.headOffset.x), y: cl(patch.headOffset.y) };
  }
  for (const key of STRINGS) {
    if (typeof patch[key] === 'string') out[key] = clipText(patch[key]);
  }
  for (const key of PATHS) {
    if (patch[key] === null) out[key] = null;
    else if (typeof patch[key] === 'string' && path.isAbsolute(patch[key])) out[key] = patch[key];
  }
  for (const key of ['petPos', 'panelPos']) {
    if (isPos(patch[key])) out[key] = { x: Math.round(patch[key].x), y: Math.round(patch[key].y) };
    else if (patch[key] === null) out[key] = null;
  }
  return out;
}

class SettingsStore {
  constructor(file) {
    this.file = file;
    this.data = { ...DEFAULTS };
    this.isNew = !fs.existsSync(file); // 首次启动：主进程据此安排开场小演示
    this.load();
  }

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.data = { ...DEFAULTS, ...sanitize(raw) };
    } catch {
      // 首次启动或文件损坏：沿用默认值
    }
  }

  get() {
    return { ...this.data };
  }

  set(patch) {
    this.data = { ...this.data, ...sanitize(patch) };
    this.save();
    return this.get();
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2));
    } catch {
      // 写不进去也不影响本次运行
    }
  }
}

module.exports = { SettingsStore, DEFAULTS, sanitize };
