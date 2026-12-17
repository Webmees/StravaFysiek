// Kleine vervanger van de Claude-dashboardruntime: dash.source, dash.calc, dash.draw, dash.data.
// Zo kan de pagina uit dashboard/index.html bijna ongewijzigd buiten Claude draaien.
window.dash = (() => {
  const sources = new Map(), calcs = new Map(), draws = new Map(), state = new Map();
  const listeners = [];

  const data = id => state.get(id) || {status: 'loading', data: null};

  function source(id, fn) { sources.set(id, fn); state.set(id, {status: 'loading', data: null}); }

  function calc(id, spec) { calcs.set(id, spec); state.set(id, {status: 'loading', data: null}); }

  function recompute() {
    for (const [id, spec] of calcs) {
      const ins = spec.inputs.map(data);
      if (ins.some(s => s.status === 'error')) state.set(id, {status: 'error', data: null, error: ins.find(s => s.status === 'error').error});
      else if (ins.some(s => s.status !== 'ok')) state.set(id, {status: 'loading', data: null});
      else {
        try { state.set(id, {status: 'ok', data: spec.fn(...ins.map(s => s.data))}); }
        catch (e) { console.error('calc', id, e); state.set(id, {status: 'error', data: null, error: e}); }
      }
    }
  }

  function runDraw(name, fn) {
    document.querySelectorAll('[data-draw="' + CSS.escape(name) + '"]').forEach(el => {
      try { fn(el); } catch (e) { console.error('draw', name, e); }
    });
  }

  // Elementen met data-source en data-field zonder eigen tekenfunctie vullen we zelf.
  function autoFill(el) {
    const s = data(el.dataset.source);
    el.classList.toggle('dash-skeleton', s.status === 'loading');
    if (s.status !== 'ok') { el.textContent = s.status === 'error' ? 'Kon niet laden' : '—'; return; }
    let rows = s.data;
    if (el.dataset.where) { const [k, v] = el.dataset.where.split('='); rows = rows.filter(r => String(r[k]) === v); }
    const row = rows[+(el.dataset.row || 0)];
    const v = row ? row[el.dataset.field] : null;
    el.textContent = v == null ? '—' : typeof v === 'number' ? v.toLocaleString('nl-NL', {maximumFractionDigits: 1}) : String(v);
  }

  function draw(name, fn) {
    if (fn) draws.set(name, fn);
    const f = draws.get(name);
    if (f) runDraw(name, f);
  }

  function drawAll() {
    for (const [name, fn] of draws) runDraw(name, fn);
    document.querySelectorAll('[data-draw][data-source][data-field]').forEach(el => { if (!draws.has(el.dataset.draw)) autoFill(el); });
    listeners.forEach(l => l());
  }

  let pending = false;
  function refresh() {
    if (pending) return; pending = true;
    requestAnimationFrame(() => { pending = false; recompute(); drawAll(); });
  }

  async function start() {
    refresh();
    await Promise.all([...sources].map(async ([id, fn]) => {
      try {
        const out = await fn();
        state.set(id, {status: 'ok', data: Array.isArray(out) ? out : out.rows, truncated: !!(out && out.truncated)});
      } catch (e) {
        console.error('source', id, e);
        state.set(id, {status: 'error', data: null, error: e});
      }
      refresh();
    }));
  }

  // Grafieken opnieuw tekenen als de breedte verandert (draaien van de telefoon).
  let lastW = window.innerWidth, timer = null;
  window.addEventListener('resize', () => {
    if (window.innerWidth === lastW) return; lastW = window.innerWidth;
    clearTimeout(timer); timer = setTimeout(drawAll, 150);
  });

  return {
    source, calc, draw, data, start, refresh,
    onUpdate: fn => listeners.push(fn),
    colors: ['var(--sf-c1)', 'var(--sf-c2)', 'var(--sf-c3)', 'var(--sf-c4)'],
  };
})();
