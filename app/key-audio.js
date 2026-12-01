'use strict';
(() => {
  const mahjong=typeof module!=='undefined'?require('./mahjong-sample.js'):globalThis.CyberMahjongSample;
  const presets={
    blue:{length:.068,noise:.48,brightness:.93,decay:256,returnTick:.012,modes:[[845,.15,138],[2390,.19,174],[4149,.11,226]]},
    mokugyo:{length:.15,noise:.10,brightness:.28,decay:85,modes:[[272,.42,27],[491,.18,50],[817,.17,77],[1463,.05,116]]},
    catpaw:{length:.061,noise:.12,brightness:.19,decay:168,modes:[[176,.40,80],[326,.18,119],[624,.08,141]]}
  };

  function mahjongWave(rate) {
    const bytes=Uint8Array.from(atob(mahjong.pcm),char=>char.charCodeAt(0));
    const pcm=new DataView(bytes.buffer);
    const length=bytes.length/2;
    const output=new Float32Array(Math.ceil(length*rate/mahjong.sampleRate));
    for (let i=0;i<output.length;i++) {
      const position=i*mahjong.sampleRate/rate;
      const index=Math.floor(position);
      const current=pcm.getInt16(index*2,true);
      const next=index+1<length?pcm.getInt16((index+1)*2,true):0;
      output[i]=(current+(next-current)*(position-index))/32768;
    }
    return output;
  }

  function waveform(profile,rate) {
    const preset=Object.hasOwn(presets,profile)?presets[profile]:null;
    if (!preset) return mahjongWave(rate);
    const samples=new Float32Array(Math.ceil(preset.length*rate));
    let seed=95713, smooth=0, previous=0, peak=0;
    for (let index=0;index<samples.length;index++) {
      const time=index/rate;
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const noise=seed/2147483648-1;
      smooth+=(noise-smooth)*preset.brightness;
      const knock=smooth+(noise-previous)*preset.brightness*.35;
      previous=noise;
      let tap=knock*preset.noise*Math.exp(-time*preset.decay);
      if (preset.returnTick&&time>=preset.returnTick) {
        tap+=(noise-smooth)*.33*Math.exp(-(time-preset.returnTick)*310);
      }
      for (const [frequency,amplitude,decay] of preset.modes) {
        tap+=Math.sin(2*Math.PI*frequency*time)*amplitude*Math.exp(-time*decay);
      }
      const envelope=Math.min(time/.00075,1,(preset.length-time)/.012);
      samples[index]=tap*Math.max(0,envelope);
      peak=Math.max(peak,Math.abs(samples[index]));
    }
    // Keep the presets comparable at the same volume setting.
    const level=(profile==='catpaw'?.31:.52)/(peak||1);
    return samples.map(value=>value*level);
  }

  class KeyboardSound {
    constructor(context) {
      this.context=context;
      this.buffers=new Map();
      this.output=context.createGain();
      const limiter=context.createDynamicsCompressor();
      limiter.threshold.value=-9;
      limiter.ratio.value=5;
      limiter.attack.value=.001;
      limiter.release.value=.08;
      this.output.connect(limiter).connect(context.destination);
    }

    setVolume(volume) {
      this.output.gain.value=volume/100;
    }

    play(profile,volume,code) {
      if (!volume) return;
      if (!this.buffers.has(profile)) {
        const rate=profile==='mahjong'?mahjong.sampleRate:this.context.sampleRate;
        const data=waveform(profile,rate);
        const buffer=this.context.createBuffer(1,data.length,rate);
        buffer.copyToChannel(data,0);
        this.buffers.set(profile,buffer);
      }
      this.setVolume(volume);
      const source=this.context.createBufferSource();
      source.buffer=this.buffers.get(profile);
      const baseRate=code==='Space'?.88:code==='Enter'||code==='NumpadEnter'?.94:1;
      source.playbackRate.value=profile==='mahjong'?baseRate*(.9+Math.random()*.2):baseRate;
      source.connect(this.output);
      source.start();
    }
  }

  const api={KeyboardSound,waveform};
  if (typeof module!=='undefined') module.exports=api;
  else globalThis.CyberKeyAudio=api;
})();
