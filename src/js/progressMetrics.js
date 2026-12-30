// Média móvel ponderada pelo tempo. A fração representa o trabalho total.
// Na importação, o índice mede a velocidade da etapa (ZIP, leitura, miniaturas).
const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const pad = n => String(n).padStart(2, '0');

export function duration(seconds) {
  const whole = Math.floor(seconds);
  if (whole < 60) return whole + ' s';
  const minutes = Math.floor(whole / 60);
  const tail = pad(whole % 60) + ' s';
  return minutes < 60 ? minutes + ' min ' + tail :
    Math.floor(minutes / 60) + ' h ' + pad(minutes % 60) + ' min ' + tail;
}

export function formatRate(rate) {
  if (!(rate > 0)) return 'Calculando…';
  if (rate >= 1) return number.format(rate) + ' fotos/s';
  return (rate * 60 < 0.1 ? '< 0,1' : number.format(rate * 60)) + ' fotos/min';
}

export function createMetrics(start, saving) {
  let samples = [], fraction = null, units = 0, phase = '', lastTotal = 0;
  function update(now, value, index, total, stage) {
    if (value === null) {
      samples = [];
      fraction = null;
      lastTotal = units = 0;
      phase = '';
      return;
    }
    if (fraction === null || value < fraction) {
      samples = [{ time: now, value, units: 0 }];
      phase = '';
    }
    fraction = value;
    if (total) {
      // A exportação atualiza a mesma foto várias vezes. Não contar callbacks.
      if (!saving && (phase !== stage || total !== lastTotal)) {
        samples = [{time:now, value, units:Math.max(0,index-1)}];
      }
      phase = stage;
      lastTotal = total;
      units = saving ? total * value : Math.max(0,index-1);
    } else if (value === 1) units = lastTotal;
    else if (phase && !saving) {
      samples = [{time:now,value,units:0}];
      phase = '';
      units = lastTotal = 0;
    }
    const prev = samples.at(-1);
    if (now - prev.time >= 250 && value > prev.value) samples.push({time:now,value,units});
  }
  function read(now) {
    const result = {elapsed: duration((now-start)/1000), eta: fraction===1?'0 s':'Calculando…', speed:'Calculando…'};
    if (fraction === null) return result;
    // Manter uma amostra anterior ao corte para fotos que demoram mais de 12 s.
    while (samples.length > 1 && samples[1].time <= now-12000) samples.shift();
    const first = samples[0];
    const seconds = (now-first.time)/1000;
    const delta = fraction-first.value;
    if (seconds >= 0.5) result.speed = formatRate((units-first.units)/seconds);
    if (fraction < 1 && seconds >= 1.5 && delta > 0) {
      result.eta = 'Cerca de ' + duration(Math.max(1, Math.round(seconds*(1-fraction)/delta)));
    }
    return result;
  }
  return {update,read};
}
